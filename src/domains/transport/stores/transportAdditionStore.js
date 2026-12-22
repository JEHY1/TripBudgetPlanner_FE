import { ref } from 'vue'
import { defineStore } from 'pinia'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { newIdempotencyKey } from '@/shared/api/idempotency'
import { isAdditionUnconfirmed } from '../errors'
import { clearPendingAddition, readPendingAddition, writePendingAddition } from '../pendingAddition'

/**
 * @typedef {import('../pendingAddition').PendingAddition} PendingAddition
 * @typedef {{ result: 'added' } | { result: 'unconfirmed' } | { result: 'rejected', error: unknown }} AdditionOutcome
 */

/**
 * 확인한 교통비를 예산에 더한다. 화면을 떠나거나 새로고침해도 두 번 더해지지 않게,
 * 결과를 확인하지 못한 요청은 키와 본문을 그대로 들고 있다가 같은 것만 다시 보낸다.
 */
export const useTransportAdditionStore = defineStore('transportAddition', () => {
  /** 보내는 중이거나 결과를 확인하지 못한 요청. 이것이 있으면 새로 더하지 않는다. */
  const pending = ref(/** @type {PendingAddition | null} */ (null))
  const sending = ref(false)

  /** 지금 사용자가 남긴 요청을 불러온다. 화면에 들어올 때 부른다. */
  function restore() {
    if (!sending.value) pending.value = readPendingAddition(useAuthStore().user?.id)
  }

  /** 다시 보내지 않기로 했거나 결과가 정해졌을 때 지운다. */
  function forget() {
    pending.value = null
    clearPendingAddition()
  }

  /** @returns {Promise<AdditionOutcome>} */
  async function send() {
    const addition = pending.value
    if (!addition || sending.value) return { result: 'unconfirmed' }
    sending.value = true
    try {
      await useTripStore().addTransportCosts(addition.tripId, addition.version, addition.items, addition.key)
      forget()
      return { result: 'added' }
    } catch (error) {
      if (isAdditionUnconfirmed(error)) return { result: 'unconfirmed' }
      forget()
      return { result: 'rejected', error }
    } finally {
      sending.value = false
    }
  }

  /**
   * 사용자가 전후 금액을 확인하고 누를 때마다 부른다. 그때마다 새 키를 쓴다.
   * @param {{ tripId: string, version: number, items: PendingAddition['items'] }} confirmed
   * @returns {Promise<AdditionOutcome>}
   */
  async function add(confirmed) {
    const userId = useAuthStore().user?.id
    if (!userId || pending.value || sending.value) return { result: 'unconfirmed' }
    pending.value = { ...confirmed, userId, key: newIdempotencyKey() }
    // 보내는 중에 새로고침해도 이어서 확인할 수 있게 먼저 남긴다.
    writePendingAddition(pending.value)
    return send()
  }

  return { pending, sending, restore, forget, add, resend: send }
})
