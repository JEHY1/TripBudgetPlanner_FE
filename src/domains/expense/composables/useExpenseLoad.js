import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'

/** 소비 내역을 불러오지 못했지만 받아 둔 내역은 있을 때, 그 합계 곁에 쓰는 말 */
export const PARTIAL_TOTAL_TEXT = '합계가 전체가 아닐 수 있어요.'

/**
 * 현재 여행의 소비 내역을 불러왔는지. 쓴 돈을 보여 주는 화면이 같은 기준으로 판단하게 한곳에 둔다.
 * - `failed`: 불러오지 못했다. 받아 둔 내역이 있으면 보여 주되 합계가 전체가 아닐 수 있다고 알린다.
 * - `missing`: 불러오지 못했고 받아 둔 내역도 없다. 0원이나 기록 없음으로 보여 주면 안 된다.
 */
export function useExpenseLoad() {
  const { current } = storeToRefs(useTripStore())
  const failed = computed(() => !!current.value.expensesError)
  const missing = computed(() => failed.value && current.value.expenses.length === 0)
  return { failed, missing }
}
