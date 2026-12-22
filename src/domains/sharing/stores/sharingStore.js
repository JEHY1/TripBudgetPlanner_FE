import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, limitRequest } from '@/shared/api/client'
import { getSharingStatus } from '../api'

const STATUS_LIMIT_MS = 10_000

/**
 * 여행 공유를 쓸 수 있는지. 화면을 그린 뒤에 읽고, 실패는 알리지 않고 "쓸 수 없음"으로 본다.
 * - `AVAILABLE`, `UNAVAILABLE`: 서버의 답. 꺼져 있어도 있던 멤버와 초대는 정리할 수 있다.
 * - `MISSING`: 이 API가 없는 이전 서버이거나 아직 확인하지 못함
 */
export const useSharingStore = defineStore('tripSharing', () => {
  const status = ref(/** @type {'AVAILABLE' | 'UNAVAILABLE' | 'MISSING'} */ ('MISSING'))
  const available = computed(() => status.value === 'AVAILABLE')
  /** 서버에 여행 공유 API가 있는지(꺼져 있어도 참) */
  const supported = computed(() => status.value !== 'MISSING')
  const invitationValidDays = ref(7)
  /** 다시 묻지 않아도 되는 답을 받았는지. 연결 실패는 다음 화면에서 다시 확인한다. */
  let settled = false
  /** @type {Promise<void> | null} */
  let request = null
  let session = 0

  /** 한 번만 확인한다. 던지지 않는다. */
  function ensure() {
    if (settled) return Promise.resolve()
    if (request) return request
    const at = session
    const run = limitRequest(STATUS_LIMIT_MS, getSharingStatus)
      .then((answer) => {
        if (at !== session) return
        status.value = answer?.status === 'AVAILABLE' ? 'AVAILABLE' : 'UNAVAILABLE'
        if (Number.isInteger(answer?.invitationValidDays)) invitationValidDays.value = answer.invitationValidDays
        settled = true
      })
      .catch((error) => {
        if (at === session) settled = error instanceof ApiError && error.status === 404
      })
      .finally(() => {
        if (at === session) request = null
      })
    request = run
    return run
  }

  function reset() {
    session++
    status.value = 'MISSING'
    settled = false
    request = null
  }

  return { status, available, supported, invitationValidDays, ensure, reset }
})
