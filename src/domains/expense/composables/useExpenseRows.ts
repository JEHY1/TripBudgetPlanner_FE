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

/**
 * 소비 목록·상세에 보여 줄 대상 이름.
 * 장소 소비는 서버 스냅샷 `placeName`을 쓴다(여행에서 뺀 장소도 이름이 남는다).
 * 스냅샷이 없는 옛 응답만 이 기기의 장소 목록으로 보완하고, `tripPlaceId`가 null이면 공통 비용 이름을 쓴다.
 */
export function expenseTargetName(
  expense: Pick<Expense, 'tripPlaceId' | 'placeName' | 'category'>,
  fallbackPlaces: ReadonlyArray<{ id: string; name: string }> = [],
): string {
  if (expense.tripPlaceId === null) return COMMON_COSTS[commonKeyOf(expense)].name
  if (expense.placeName) return expense.placeName
  return fallbackPlaces.find((place) => place.id === expense.tripPlaceId)?.name ?? '여행에서 뺀 장소'
}

function workspacePlaces() {
  const workspace = useTripStore().current
  return [...workspace.places, ...workspace.removedPlaces]
}

export function toExpenseRow(expense: Expense, withDate = true): ExpenseRow {
  const category = EXPENSE_CATEGORIES[expense.category]
  const metaParts = [withDate ? formatMonthDay(expense.spentOn) : null, category.label, expense.memo || null]
  return {
    id: expense.id,
    name: expenseTargetName(expense, expense.placeName ? [] : workspacePlaces()),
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
