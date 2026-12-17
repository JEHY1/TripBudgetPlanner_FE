import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useTripSchedule } from '@/domains/trip/composables/useTripSchedule'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { commonKeyOf } from '@/domains/expense/composables/useExpenseRows'
import { CATEGORY_ORDER, COMMON_COSTS, COMMON_COST_ORDER, EXPENSE_CATEGORIES } from '@/domains/expense/constants'
import { formatLongDay, formatMonthDay } from '@/shared/utils/date'
import { formatWon, toPercentWidth } from '@/shared/utils/format'

/** 리포트 화면 차트용 데이터 (유형별 · 장소별 · 일자별) */
export function useReportCharts() {
  const { current } = storeToRefs(useTripStore())
  const { tripDates } = useTripSchedule()
  const { places } = useSavedPlaces()

  const expenses = computed(() => current.value.expenses)
  const total = computed(() => expenses.value.reduce((s, e) => s + e.amount, 0))

  /* ---------- 유형별 ---------- */
  const categoryRows = computed(() =>
    CATEGORY_ORDER.map((key) => {
      const amount = expenses.value.filter((e) => e.category === key).reduce((s, e) => s + e.amount, 0)
      return { key, name: EXPENSE_CATEGORIES[key].label, color: EXPENSE_CATEGORIES[key].color, amount }
    })
      .filter((r) => r.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .map((r) => ({
        ...r,
        amountText: formatWon(r.amount),
        pct: total.value ? `${Math.round((r.amount / total.value) * 100)}%` : '0%',
      })),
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
  const placeRows = computed(() => {
    const placeItems = places.value.map((p) => ({ key: p.id, name: p.name, plan: p.plannedCost, spent: p.spent }))
    const removedItems = current.value.removedPlaces.flatMap((place) => {
      const spent = expenses.value
        .filter((expense) => expense.tripPlaceId === place.id)
        .reduce((sum, expense) => sum + expense.amount, 0)
      return spent > 0
        ? [{ key: place.id, name: place.name, plan: place.plannedCost, spent }]
        : []
    })
    const commonItems = COMMON_COST_ORDER.map((key) => ({
      key,
      name: COMMON_COSTS[key].name,
      plan: current.value.budget?.commonCosts.find((row) => row.costType === key)?.plannedCost ?? null,
      spent: expenses.value.filter((e) => !e.tripPlaceId && commonKeyOf(e) === key).reduce((s, e) => s + e.amount, 0),
    })).filter((c) => (c.plan ?? 0) > 0 || c.spent > 0)

    const items = [...placeItems, ...removedItems, ...commonItems]
    const scale = Math.max(1, ...items.map((i) => Math.max(i.plan ?? 0, i.spent)))

    return items.map((i) => {
      const plan = i.plan ?? 0
      const diff = plan - i.spent
      let note = `계획 ${formatWon(plan)}`
      if (i.plan === null || plan === 0) note = '계획 없이 쓴 돈'
      else if (diff > 0) note += ` · ${formatWon(diff)} 남음`
      else if (diff < 0) note += ` · ${formatWon(-diff)} 더 씀`
      else note += ' · 계획대로'
      return {
        ...i,
        spentText: formatWon(i.spent),
        planW: toPercentWidth(plan / scale),
        spentW: toPercentWidth(i.spent / scale),
        color: plan > 0 && i.spent > plan ? 'var(--color-warn)' : 'var(--color-brand)',
        note,
      }
    })
  })

  /* ---------- 일자별 ---------- */
  const dayCols = computed(() => {
    const dates = [...tripDates.value]
    const outside = expenses.value.filter((e) => !dates.includes(e.spentOn))
    const cols = dates.map((date, i) => {
      const amount = expenses.value.filter((e) => e.spentOn === date).reduce((s, e) => s + e.amount, 0)
      return { key: date, label: `${i + 1}일차`, full: `${i + 1}일차 · ${formatLongDay(date)}`, amount }
    })
    if (outside.length) {
      cols.push({ key: 'outside', label: '기간 외', full: '여행 기간 외', amount: outside.reduce((s, e) => s + e.amount, 0) })
    }
    const max = Math.max(1, ...cols.map((c) => c.amount))
    const maxAmount = Math.max(...cols.map((c) => c.amount))
    return cols.map((c) => ({
      ...c,
      amountText: formatWon(c.amount),
      short: c.amount >= 10_000 ? `${Math.round(c.amount / 10_000)}만` : c.amount.toLocaleString('ko-KR'),
      h: `${Math.max(4, (c.amount / max) * 130)}px`,
      color: c.amount > 0 && c.amount === maxAmount ? 'var(--color-brand)' : 'var(--color-brand-tint)',
    }))
  })

  /* ---------- 방문한 장소 ---------- */
  const visited = computed(() =>
    places.value
      .filter((p) => p.visitedOn)
      .map((p) => ({
        id: p.id,
        attractionId: p.attractionId,
        name: p.name,
        date: formatMonthDay(p.visitedOn as string),
      })),
  )

  return { categoryRows, topCategory, donutBackground, placeRows, dayCols, visited }
}
