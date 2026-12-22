import { computed, onScopeDispose, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import { openLoginAfterWithdrawal } from '@/app/withdrawalExit'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useWithdrawalStore, type WithdrawalOutcome } from '@/domains/auth/stores/withdrawalStore'
import { clearInviteToken } from '@/domains/sharing/inviteToken'
import { ApiError } from '@/shared/api/client'

/** 이보다 긴 `Retry-After`는 잘못된 값으로 보고 시간을 말하지 않는다(서버 제한은 15분). */
const MAX_RETRY_SECONDS = 24 * 60 * 60

/** 429 안내. 남은 시간은 분으로 올린다. */
export function rateLimitText(retryAfterSeconds: number | null): string {
  const known = retryAfterSeconds !== null && retryAfterSeconds <= MAX_RETRY_SECONDS
  const when = known ? `약 ${Math.ceil(retryAfterSeconds / 60)}분 후` : '잠시 후'
  return `비밀번호를 여러 번 틀렸어요. ${when}에 다시 시도해 주세요. 그동안 로그인도 막힐 수 있으니 로그아웃하지 말고 기다려 주세요.`
}

/**
 * 탈퇴 화면의 입력과 결과. 비밀번호는 여기에만 두고, 보내거나 화면을 떠나면 바로 지운다.
 * `onSettled`는 처리가 끝나 확인 시트를 닫아야 할 때 부른다.
 */
export function useWithdrawal(onSettled: () => void) {
  const router = useRouter()
  const store = useWithdrawalStore()
  const { phase } = storeToRefs(store)
  const password = ref('')
  /** 비밀번호 칸의 오류 */
  const fieldError = ref<string | null>(null)
  /** 비밀번호와 무관한 실패 안내 */
  const formError = ref<string | null>(null)
  /** 응답을 받지 못한 탈퇴를 확인한 결과 */
  const outcome = ref<Exclude<WithdrawalOutcome, 'withdrawn'> | null>(null)
  const busy = computed(() => phase.value !== 'idle')

  function clearErrors() {
    fieldError.value = null
    formError.value = null
  }

  /** 확인 시트를 열어도 되는지 본다. 비밀번호가 없으면 칸에 오류를 보인다. */
  function validate(): boolean {
    clearErrors()
    if (!password.value) fieldError.value = '현재 비밀번호를 입력해 주세요.'
    return !!password.value
  }

  async function showFailure(error: unknown) {
    if (!(error instanceof ApiError)) throw error
    if (error.status === 401) {
      // refresh도 401: 세션이 끝났거나 다른 곳에서 이미 탈퇴했다. 어느 쪽인지 몰라 기기 데이터는 지우지 않는다.
      useAuthStore().clearSession()
      clearInviteToken()
      await router.replace({ name: 'login', query: { redirect: '/account', session: 'expired' } })
      return
    }
    if (error.code === 'INVALID_CURRENT_PASSWORD') fieldError.value = '현재 비밀번호가 맞지 않아요. 다시 입력해 주세요.'
    else if (error.code === 'VALIDATION_ERROR') fieldError.value = '현재 비밀번호를 다시 입력해 주세요.'
    else if (error.status === 429) formError.value = rateLimitText(error.retryAfterSeconds)
    else if (error.status === 500) formError.value = '탈퇴하지 못했어요. 지워진 것은 없으니 잠시 뒤 다시 시도해 주세요.'
    // 탈퇴 API가 없는 서버의 404 등(지금 master 백엔드는 없는 경로에 500을 주어 위 안내가 나온다)
    else formError.value = '지금은 탈퇴할 수 없어요. 잠시 뒤 다시 시도해 주세요.'
    onSettled()
  }

  function showOutcome(result: WithdrawalOutcome) {
    if (result === 'withdrawn') {
      openLoginAfterWithdrawal(router)
      return
    }
    outcome.value = result
    onSettled()
  }

  async function submit() {
    if (busy.value || !password.value) return
    const currentPassword = password.value
    password.value = ''
    clearErrors()
    try {
      showOutcome(await store.submit(currentPassword))
    } catch (error) {
      await showFailure(error)
    }
  }

  async function recheck() {
    if (busy.value) return
    showOutcome(await store.check())
  }

  /** 계정 화면으로 돌아갔다. 결과를 모르는 탈퇴는 다시 들어와도 먼저 확인하게 남긴다. */
  function leave() {
    password.value = ''
    clearErrors()
    if (outcome.value === 'active') outcome.value = null
  }

  // 응답을 기다리는 동안 새로고침하거나 탭을 닫으려 하면 브라우저가 한 번 묻는다.
  const askBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
  const stopAsking = () => window.removeEventListener('beforeunload', askBeforeUnload)
  watch(
    phase,
    (now) => {
      if (now === 'sending' || now === 'checking') window.addEventListener('beforeunload', askBeforeUnload)
      else stopAsking()
    },
    { flush: 'sync' },
  )
  onScopeDispose(() => {
    stopAsking()
    password.value = ''
  })

  return { phase, busy, password, fieldError, formError, outcome, validate, submit, recheck, leave }
}
