import { computed, type Ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { placeSheetQuery } from '@/domains/place/placeSheet'
import { COMMON_COSTS, COMMON_COST_ORDER, EXPENSE_CATEGORIES } from '@/domains/expense/constants'
import type { CommonCostKey } from '@/domains/expense/types'
import type { ReportSummaryDto } from '@/domains/report/api'
import { formatLongDay, formatMonthDay } from '@/shared/utils/date'
import { formatWon, toPercentWidth } from '@/shared/utils/format'
import { isOverBudget } from '@/domains/budget/overBudget'

interface PlaceItem {
  key: string
  name: string
  /** 계획 금액 (null = 미정) */
  plan: number | null
  spent: number
}

/**
 * 리포트 화면 차트용 데이터 (유형별 · 장소별 · 일자별).
 * 금액은 서버 실시간 집계(`ReportSummary`)를 쓰고, 계획 금액은 예산 요약/담은 장소에서 가져온다.
 */
export function useReportCharts(summary: Ref<ReportSummaryDto | null>) {
  const { current } = storeToRefs(useTripStore())
  const { places } = useSavedPlaces()

  const total = computed(() => summary.value?.spentTotal ?? 0)

  /* ---------- 유형별 ---------- */
  const categoryRows = computed(() =>
    [...(summary.value?.byCategory ?? [])]
      .filter((row) => row.amount > 0 && row.category in EXPENSE_CATEGORIES)
      .sort((a, b) => b.amount - a.amount)
      .map((row) => {
        const meta = EXPENSE_CATEGORIES[row.category]
        return {
          key: row.category,
          name: meta.label,
          color: meta.color,
          amount: row.amount,
          amountText: formatWon(row.amount),
          pct: total.value ? `${Math.round((row.amount / total.value) * 100)}%` : '0%',
        }
      }),
  )

  const topCategory = computed(() => categoryRows.value[0]?.name ?? '-')

  const donutBackground = computed(() => {
    if (!total.value) return 'var(--color-track)'
    let acc = 0
    const stops = categoryRows.value.map((r) => {
      const from = (acc / total.value) * 360
      acc += r.amount
      const to = (acc / total.value) * 360
      return `${r.color} ${from}deg ${to}deg`
    })
    return `conic-gradient(${stops.join(', ')})`
  })

  /* ---------- 장소별 (장소 + 공통 비용) ---------- */
  function commonPlan(key: CommonCostKey): number | null {
    return current.value.budget?.commonCosts.find((row) => row.costType === key)?.plannedCost ?? null
  }

  const placeRows = computed(() => {
    const planByPlace = new Map(places.value.map((p) => [p.id, p.plannedCost]))
    // 서버 집계: 소비가 있는 장소(빠진 장소 포함, 스냅샷 이름) + 공통 비용. 금액 내림차순.
    const spentItems: PlaceItem[] = (summary.value?.byPlace ?? []).map((row) =>
      row.tripPlaceId !== null
        ? { key: `place:${row.tripPlaceId}`, name: row.name, plan: planByPlace.get(row.tripPlaceId) ?? null, spent: row.amount }
        : {
            key: `common:${row.commonCostType}`,
            name: row.commonCostType ? COMMON_COSTS[row.commonCostType].name : row.name,
            plan: row.commonCostType ? commonPlan(row.commonCostType) : null,
            spent: row.amount,
          },
    )
    const seen = new Set(spentItems.map((item) => item.key))
    // 아직 쓰지 않은 담은 장소와 계획만 있는 공통 비용도 계획 대비로 보여준다.
    const planOnlyItems: PlaceItem[] = [
      ...places.value
        .filter((p) => !seen.has(`place:${p.id}`))
        .map((p) => ({ key: `place:${p.id}`, name: p.name, plan: p.plannedCost, spent: 0 })),
      ...COMMON_COST_ORDER.filter((key) => !seen.has(`common:${key}`) && (commonPlan(key) ?? 0) > 0).map((key) => ({
        key: `common:${key}`,
        name: COMMON_COSTS[key].name,
        plan: commonPlan(key),
        spent: 0,
      })),
    ]

    const items = [...spentItems, ...planOnlyItems]
    const scale = Math.max(1, ...items.map((i) => Math.max(i.plan ?? 0, i.spent)))

    return items.map((i) => {
      const plan = i.plan ?? 0
      const diff = plan - i.spent
      let note = `계획 ${formatWon(plan)}`
      if (plan === 0 && i.spent > 0) note = '계획 없이 쓴 돈'
      else if (i.plan === null) note = '계획 미정'
      else if (diff > 0) note += ` · ${formatWon(diff)} 남음`
      else if (diff < 0) note += ` · ${formatWon(-diff)} 더 씀`
      else note += ' · 계획대로'
      return {
        ...i,
        spentText: formatWon(i.spent),
        planW: toPercentWidth(plan / scale),
        spentW: toPercentWidth(i.spent / scale),
        color: isOverBudget(i.spent, i.plan) ? 'var(--color-warn)' : 'var(--color-brand)',
        note,
      }
    })
  })

  /* ---------- 일자별 ---------- */
  const dayCols = computed(() => {
    const rows = summary.value?.byDay ?? []
    let dayNumber = 0
    const cols = rows.flatMap((row) => {
      if (row.outsideTrip || row.date === null) {
        return row.amount > 0
          ? [{ key: 'outside', label: '기간 외', full: '여행 기간 외', amount: row.amount }]
          : []
      }
      dayNumber += 1
      return [{ key: row.date, label: `${dayNumber}일차`, full: `${dayNumber}일차 · ${formatLongDay(row.date)}`, amount: row.amount }]
    })
    const max = Math.max(1, ...cols.map((c) => c.amount))
    const maxAmount = Math.max(0, ...cols.map((c) => c.amount))
    return cols.map((c) => ({
      ...c,
      amountText: formatWon(c.amount),
      short: c.amount >= 10_000 ? `${Math.round(c.amount / 10_000)}만` : c.amount.toLocaleString('ko-KR'),
      h: `${Math.max(4, (c.amount / max) * 130)}px`,
      color: c.amount > 0 && c.amount === maxAmount ? 'var(--color-brand)' : 'var(--color-brand-tint)',
    }))
  })

  /* ---------- 방문한 장소 (아직 오지 않은 방문 예정일은 뺀다) ---------- */
  const visited = computed(() =>
    places.value
      .filter((p) => p.visit === 'visited')
      .map((p) => ({
        id: p.id,
        sheet: placeSheetQuery(p),
        name: p.name,
        date: formatMonthDay(p.visitedOn as string),
      })),
  )

  /** 담은 공연의 이름이 나오면 출처를 함께 표시한다 */
  const hasPerformance = computed(() => places.value.some((p) => p.performanceId))

  return { hasPerformance, categoryRows, topCategory, donutBackground, placeRows, dayCols, visited }
}
