import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { actorName, duplicatedNicknames } from '@/domains/sharing/people'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripShared } from '@/domains/trip/types'

/**
 * 지출을 기록한 사람의 이름. 돈을 낸 사람이 아니다.
 * 혼자 쓰는 여행에서는 군더더기라 보여 주지 않는다. 지금은 혼자여도 다른 사람이 기록한 지출이 남아 있으면 보여 준다.
 */
export function useRecorder() {
  const auth = useAuthStore()
  const { current } = storeToRefs(useTripStore())
  const recorders = computed(() => (current.value.expenses ?? []).map((expense) => expense.recordedBy).filter((actor) => !!actor))
  const visible = computed(
    () =>
      isTripShared(current.value.trip) ||
      recorders.value.some((actor) => actor.state === 'WITHDRAWN' || (actor.state === 'USER' && actor.userId !== auth.user?.id)),
  )
  const duplicated = computed(() =>
    duplicatedNicknames([...recorders.value, ...(current.value.trip.owner ? [current.value.trip.owner] : [])]),
  )

  /**
   * @param {import('../types').Expense} expense
   * @returns {{ name: string, text: string } | null} 이름과, 목록에 쓰는 짧은 문장
   */
  function recorderOf(expense) {
    const actor = visible.value ? expense.recordedBy : null
    if (actor?.state === 'USER' && actor.userId === auth.user?.id) return { name: '나', text: '내가 기록' }
    const name = actorName(actor, duplicated.value)
    return name && { name, text: actor?.state === 'WITHDRAWN' ? `${name}가 기록` : `${name} 님이 기록` }
  }

  return { recorderOf }
}
