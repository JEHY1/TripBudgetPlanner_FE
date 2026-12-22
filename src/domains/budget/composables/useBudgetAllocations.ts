import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { commonKeyOf } from '@/domains/expense/composables/useExpenseRows'
import { PLACE_ALLOC_COLORS, COMMON_ALLOC_COLORS, COMMON_COSTS, COMMON_COST_ORDER } from '@/domains/expense/constants'
import type { CommonCostKey } from '@/domains/expense/types'
import { formatWon, toPercentWidth } from '@/shared/utils/format'
import { isOverBudget } from '../overBudget'

export type AllocTarget = { kind: 'place'; id: string } | { kind: 'common'; id: CommonCostKey }

export interface AllocRow {
  target: AllocTarget
  name: string
  color: string
  /** 계획 금액 (null = 미정) */
  plan: number | null
  spent: number
  val: string
  valMuted: boolean
  barW: string
  over: boolean
  sub: string
}

function toRow(target: AllocTarget, name: string, color: string, plan: number | null, spent: number): AllocRow {
  const over = isOverBudget(spent, plan)
  return {
    target,
    name,
    color,
    plan,
    spent,
    val: plan !== null ? formatWon(plan) : '미정',
    valMuted: plan === null || plan === 0,
    barW: toPercentWidth(plan !== null && plan > 0 ? spent / plan : 0),
    over,
    sub: `쓴 돈 ${formatWon(spent)}`,
  }
}

/** 예산 관리 화면 — 장소별 / 공통 비용 배분 */
export function useBudgetAllocations() {
  const { current } = storeToRefs(useTripStore())
  const { places } = useSavedPlaces()

  const placeRows = computed(() =>
    places.value.map((p, i) =>
      toRow(
        { kind: 'place', id: p.id },
        p.attraction.name,
        PLACE_ALLOC_COLORS[i % PLACE_ALLOC_COLORS.length],
        p.plannedCost,
        p.spent,
      ),
    ),
  )

  const commonRows = computed(() =>
    COMMON_COST_ORDER.map((key) => {
      const spent = current.value.expenses
        .filter((e) => !e.tripPlaceId && commonKeyOf(e) === key)
        .reduce((s, e) => s + e.amount, 0)
      const plan = current.value.budget?.commonCosts.find((row) => row.costType === key)?.plannedCost ?? null
      return toRow({ kind: 'common', id: key }, COMMON_COSTS[key].name, COMMON_ALLOC_COLORS[key], plan, spent)
    }),
  )

  const segments = computed(() =>
    [...placeRows.value, ...commonRows.value].flatMap((r) =>
      r.plan !== null && r.plan > 0 ? [{ key: `${r.target.kind}:${r.target.id}`, flex: r.plan, color: r.color }] : [],
    ),
  )

  return { placeRows, commonRows, segments }
}
