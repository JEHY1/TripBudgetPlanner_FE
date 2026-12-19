import { ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, apiRequest, apiRequestWithMeta, renewAccessToken } from '@/shared/api/client'
import { useWebPushStore } from '@/domains/notification/stores/webPushStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useAuthStore } from './authStore'
import { useDraftStore } from './draftStore'

/** 다른 탭에 탈퇴한 사용자 ID를 알리는 키. 알린 뒤 바로 지워 저장소에 남지 않는다. */
export const WITHDRAWN_SIGNAL_KEY = 'enjoytrip:withdrawn'

/** 탈퇴 응답을 기다리는 시간. 서버가 최대 약 20초 걸리고(계약 D38) 그 앞에 refresh가 끼어들 수 있다. */
export const WITHDRAWAL_LIMIT_MS = 45_000
/** 탈퇴됐는지 확인하는 요청 전체를 기다리는 시간 */
export const WITHDRAWAL_CHECK_LIMIT_MS = 15_000

/**
 * - `withdrawn`: 탈퇴됐고 이 기기의 정리까지 끝남
 * - `active`: 응답을 못 받았고 계정이 아직 있음. 서버가 아직 처리 중일 수 있다
 * - `unknown`: 응답을 못 받았고 확인도 하지 못함
 */
export type WithdrawalOutcome = 'withdrawn' | 'active' | 'unknown'
export type WithdrawalPhase = 'idle' | 'sending' | 'checking' | 'cleaning'

/** `ms` 안에 끝나지 않으면 요청을 끊고 실패로 돌려준다. 끊긴 뒤에는 다시 보내지 않는다. */
async function limitRequest<T>(ms: number, send: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new ApiError(0, 'TIMEOUT'))
    }, ms)
  })
  try {
    return await Promise.race([send(controller.signal), timeout])
  } finally {
    clearTimeout(timer)
  }
}

/** 탈퇴됐는지 알 수 없는 실패. 500은 서버가 모두 되돌린 것이지만 502·503·504는 프록시가 준 답일 수 있다. */
function isResultUnknown(error: unknown) {
  return !(error instanceof ApiError) || error.status === 0 || error.status > 500
}

const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401

/** refresh까지 401이면 탈퇴된 것으로 본다. 그 밖에 확인하지 못한 경우는 단정하지 않는다. */
async function readAccount(signal: AbortSignal): Promise<WithdrawalOutcome> {
  const getMe = () => apiRequest('/users/me', { retryUnauthorized: false, signal })
  try {
    await getMe()
    return 'active'
  } catch (error) {
    if (!isUnauthorized(error)) return 'unknown'
  }
  try {
    if (!(await renewAccessToken())) return 'withdrawn'
    await getMe()
    return 'active'
  } catch {
    return 'unknown'
  }
}

/** 회원 탈퇴(계약 D38): 요청, 결과 확인, 이 기기에 남은 사용자 데이터 정리. 비밀번호는 보관하지 않는다. */
export const useWithdrawalStore = defineStore('withdrawal', () => {
  const phase = ref<WithdrawalPhase>('idle')
  /** 탈퇴를 보냈지만 결과를 확정하지 못한 사용자 */
  let unconfirmedUserId: string | null = null

  function isUnconfirmed() {
    return unconfirmedUserId !== null && unconfirmedUserId === useAuthStore().user?.id
  }

  /**
   * 탈퇴를 요청한다. 서버가 거절한 것이 분명하면 `ApiError`를 던지고 아무것도 지우지 않는다.
   * 응답을 받지 못했으면 이어서 확인한 결과를 돌려준다.
   */
  async function submit(currentPassword: string): Promise<WithdrawalOutcome> {
    const userId = useAuthStore().user?.id
    if (phase.value !== 'idle' || !userId) throw new Error('WITHDRAWAL_NOT_ALLOWED')
    phase.value = 'sending'
    unconfirmedUserId = userId
    try {
      const { data } = await limitRequest(WITHDRAWAL_LIMIT_MS, (signal) =>
        apiRequestWithMeta('/users/me/withdrawal', { method: 'POST', body: { currentPassword }, signal }),
      )
      // 완료는 본문 없는 204뿐이다. 중간 장비가 준 다른 성공 응답은 믿지 않고 확인한다.
      if (data !== undefined) throw new ApiError(0, 'UNEXPECTED_RESPONSE')
    } catch (error) {
      if (isResultUnknown(error)) return confirm()
      unconfirmedUserId = null
      phase.value = 'idle'
      throw error
    }
    await finish()
    return 'withdrawn'
  }

  async function confirm(): Promise<WithdrawalOutcome> {
    phase.value = 'checking'
    const outcome = await limitRequest(WITHDRAWAL_CHECK_LIMIT_MS, readAccount).catch(() => 'unknown' as const)
    if (outcome === 'withdrawn') await finish()
    else phase.value = 'idle'
    return outcome
  }

  /** 결과를 받지 못한 탈퇴가 됐는지 다시 확인한다. 탈퇴 요청은 다시 보내지 않는다. */
  async function check(): Promise<WithdrawalOutcome> {
    if (phase.value !== 'idle') throw new Error('WITHDRAWAL_NOT_ALLOWED')
    return confirm()
  }

  /**
   * 이 탭의 상태와 저장소에서 이 사용자의 데이터를 지운다. 다른 사용자의 데이터는 남긴다.
   * @returns 이 탭이 그 사용자로 로그인해 있었는지
   */
  function forget(userId: string): boolean {
    const auth = useAuthStore()
    const drafts = useDraftStore()
    const wasSignedIn = auth.user?.id === userId
    if (wasSignedIn || drafts.draft?.userId === userId) drafts.clear()
    if (wasSignedIn) auth.clearSession()
    useTripStore().forgetLocalData(userId)
    return wasSignedIn
  }

  /**
   * 탈퇴가 끝난 뒤 API 요청 없이 이 기기를 정리한다. 앱을 새로 열 때까지 `phase`는 `cleaning`이다.
   * 데이터를 먼저 지우고, 끝나지 않을 수 있는 브라우저 구독 해제는 제한 시간까지만 기다린다.
   */
  async function finish() {
    const userId = useAuthStore().user?.id
    phase.value = 'cleaning'
    unconfirmedUserId = null
    const released = useWebPushStore().releaseForWithdrawal()
    if (userId) {
      forget(userId)
      try {
        localStorage.setItem(WITHDRAWN_SIGNAL_KEY, userId)
        localStorage.removeItem(WITHDRAWN_SIGNAL_KEY)
      } catch {
        // 알리지 못한 탭은 다음 요청의 401로 정리된다.
      }
    }
    await released
  }

  return { phase, isUnconfirmed, submit, check, forget, finish }
})
