import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { COMMON_COSTS, EXPENSE_CATEGORIES } from '../constants'
import type { CommonCostKey, Expense } from '../types'
import type { IconName } from '@/shared/components/icon/icons'
import { formatMonthDay } from '@/shared/utils/date'
import { formatWon } from '@/shared/utils/format'

export interface ExpenseRow {
  id: string
  name: string
  meta: string
  icon: IconName
  amount: string
  raw: Expense
}

/** 장소 없는 소비를 공통 비용 항목으로 매핑 */
export function commonKeyOf(expense: Pick<Expense, 'category'>): CommonCostKey {
  if (expense.category === 'lodging') return 'lodging'
  if (expense.category === 'transport') return 'transport'
  return 'etc'
}

export function expenseTargetName(expense: Expense): string {
  if (expense.tripPlaceId) {
    const workspace = useTripStore().current
    const saved = [...workspace.places, ...workspace.removedPlaces].find(
      (place) => place.id === expense.tripPlaceId,
    )
    // 소비 응답에는 장소 이름 스냅샷이 없어 빠진 장소는 이 기기에 남은 스냅샷으로만 이름을 알 수 있다.
    return saved?.name ?? '여행에서 뺀 장소'
  }
  return COMMON_COSTS[commonKeyOf(expense)].name
}

export function toExpenseRow(expense: Expense, withDate = true): ExpenseRow {
  const category = EXPENSE_CATEGORIES[expense.category]
  const metaParts = [withDate ? formatMonthDay(expense.spentOn) : null, category.label, expense.memo || null]
  return {
    id: expense.id,
    name: expenseTargetName(expense),
    meta: metaParts.filter(Boolean).join(' · '),
    icon: category.icon,
    amount: formatWon(expense.amount),
    raw: expense,
  }
}

/** 최신순 정렬된 소비 목록 */
export function useExpenseRows() {
  const { current } = storeToRefs(useTripStore())

  const sorted = computed(() =>
    [...current.value.expenses].sort(
      (a, b) =>
        b.spentOn.localeCompare(a.spentOn) ||
        b.createdAt.localeCompare(a.createdAt) ||
        b.id.localeCompare(a.id),
    ),
  )
  const rows = computed(() => sorted.value.map((e) => toExpenseRow(e)))

  return { sorted, rows }
}
