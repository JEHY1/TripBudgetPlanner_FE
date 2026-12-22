import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useRecorder } from './useRecorder'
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

/**
 * 소비 한 줄. 장소 소비는 장소 이름을 제목으로 쓰고 영수증 상호를 덧붙인다.
 * 장소가 없으면 '기타' 같은 공통 비용 이름 대신 상호를 제목으로 쓴다.
 * `recorder`는 기록한 사람 문장이다(`useRecorder`).
 */
export function toExpenseRow(expense: Expense, withDate = true, recorder: string | null = null): ExpenseRow {
  const category = EXPENSE_CATEGORIES[expense.category]
  const merchant = expense.merchantName || null
  const merchantAsName = merchant !== null && expense.tripPlaceId === null
  const metaParts = [
    withDate ? formatMonthDay(expense.spentOn) : null,
    merchantAsName ? null : merchant,
    category.label,
    recorder,
    expense.memo || null,
  ]
  return {
    id: expense.id,
    name: merchantAsName ? merchant : expenseTargetName(expense, expense.placeName ? [] : workspacePlaces()),
    meta: metaParts.filter(Boolean).join(' · '),
    icon: category.icon,
    amount: formatWon(expense.amount),
    raw: expense,
  }
}

/** 내역 검색: 대상 이름(장소·공통 비용)·영수증 상호·메모에 검색어가 있는지 (서버 `keyword`처럼 대소문자 무시) */
export function matchesExpenseKeyword(expense: Expense, keyword: string): boolean {
  const name = expenseTargetName(expense, expense.placeName ? [] : workspacePlaces())
  return [name, expense.merchantName, expense.memo].some((text) => text?.toLowerCase().includes(keyword.toLowerCase()))
}

/** 최신순 정렬된 소비 목록 */
export function useExpenseRows() {
  const { current } = storeToRefs(useTripStore())

  const { recorderOf } = useRecorder()
  const sorted = computed(() =>
    [...current.value.expenses].sort(
      (a, b) =>
        b.spentOn.localeCompare(a.spentOn) ||
        b.createdAt.localeCompare(a.createdAt) ||
        b.id.localeCompare(a.id),
    ),
  )
  const rows = computed(() => sorted.value.map((e) => toExpenseRow(e, true, recorderOf(e)?.text)))

  return { sorted, rows }
}
