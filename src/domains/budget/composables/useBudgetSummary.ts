import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useTripSchedule } from '@/domains/trip/composables/useTripSchedule'
import { PARTIAL_TOTAL_TEXT, useExpenseLoad } from '@/domains/expense/composables/useExpenseLoad'
import { formatWon } from '@/shared/utils/format'
import { isOverBudget } from '../overBudget'

const UNKNOWN_AMOUNT = '알 수 없어요'

/** 예산·소비 요약 (홈 히어로 카드, 리포트 공통) */
export function useBudgetSummary() {
  const { current, trip } = storeToRefs(useTripStore())
  const { remainingDays, status } = useTripSchedule()
  const { failed, missing } = useExpenseLoad()

  const spent = computed(() => current.value.expenses.reduce((sum, e) => sum + e.amount, 0))
  const budget = computed(() => trip.value.budget)
  const hasBudget = computed(() => budget.value != null && budget.value > 0)
  const remaining = computed(() => (budget.value ?? 0) - spent.value)
  const isOver = computed(() => isOverBudget(spent.value, budget.value))
  const rate = computed(() => (hasBudget.value ? spent.value / (budget.value as number) : 0))

  /**
   * 장소별 + 공통 비용 계획 합계 (미정은 0으로 셈). 서버 예산 요약의 `allocated`를 쓰고,
   * 아직 못 불러왔으면 장소 계획만 더한 값을 임시로 보여준다.
   */
  const allocated = computed(
    () => current.value.budget?.allocated ?? current.value.places.reduce((s, p) => s + (p.plannedCost ?? 0), 0),
  )
  /** `budget - allocated`. 예산 미정이면 null (0으로 오인하지 않음) */
  const unallocated = computed(() =>
    current.value.budget ? current.value.budget.unallocated : budget.value === null ? null : budget.value - allocated.value,
  )

  const hero = computed(() => {
    // 쓴 돈을 모르면 거기서 계산하는 금액을 0원이나 전체 예산으로 보여 주지 않는다.
    if (missing.value) {
      return {
        label: hasBudget.value ? '남은 예산' : '지금까지 쓴 돈',
        amount: UNKNOWN_AMOUNT,
        line: '소비 내역을 불러오면 계산해 드려요.',
        color: 'var(--color-text)',
      }
    }
    const known = knownHero()
    return failed.value ? { ...known, line: `${known.line} ${PARTIAL_TOTAL_TEXT}` } : known
  })

  function knownHero() {
    if (!hasBudget.value) {
      return {
        label: '지금까지 쓴 돈',
        amount: formatWon(spent.value),
        line: '예산을 정하면 하루에 쓸 수 있는 돈을 알려드려요.',
        color: 'var(--color-text)',
      }
    }
    if (isOver.value) {
      return {
        label: '계획보다 더 쓴 금액',
        amount: formatWon(-remaining.value),
        line: '괜찮아요. 남은 일정은 예산 관리에서 다시 나눠볼 수 있어요.',
        color: 'var(--color-warn)',
      }
    }
    const days = remainingDays.value
    const line =
      status.value === 'completed' || days === 0
        ? '여행을 잘 마쳤어요. 결산 리포트에서 돌아보세요.'
        : `남은 ${days}일 동안 하루 ${formatWon(Math.floor(remaining.value / days))}씩 쓸 수 있어요.`
    return { label: '남은 예산', amount: formatWon(remaining.value), line, color: 'var(--color-brand)' }
  }

  /** 카드에 쓸 쓴 돈. 불러오지 못해 모르면 금액 대신 그렇다고 쓴다. */
  const spentText = computed(() => (missing.value ? UNKNOWN_AMOUNT : formatWon(spent.value)))

  return { spent, spentText, budget, hasBudget, remaining, isOver, rate, allocated, unallocated, hero }
}
