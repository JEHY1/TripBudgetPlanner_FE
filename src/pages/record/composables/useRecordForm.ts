import { computed, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useTripSchedule } from '@/domains/trip/composables/useTripSchedule'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { commonKeyOf } from '@/domains/expense/composables/useExpenseRows'
import { COMMON_COSTS, COMMON_COST_ORDER } from '@/domains/expense/constants'
import type { CommonCostKey, ExpenseCategory } from '@/domains/expense/types'
import { useAmountInput } from '@/shared/composables/useAmountInput'
import type { IconName } from '@/shared/components/icon/icons'
import { formatWon } from '@/shared/utils/format'

export type RecordTarget = { kind: 'place'; id: string } | { kind: 'common'; id: CommonCostKey }

export interface TargetOption {
  key: string
  target: RecordTarget
  name: string
  sub: string
  img: string | null
  icon: IconName
}

const COMMON_DEFAULT_CATEGORY: Record<CommonCostKey, ExpenseCategory> = {
  transport: 'transport',
  lodging: 'lodging',
  etc: 'etc',
}

/** 소비 기록(신규/수정) 폼 상태 */
export function useRecordForm(options: { expenseId?: string; placeId?: string }) {
  const tripStore = useTripStore()
  const { current } = storeToRefs(tripStore)
  const { today, tripDates } = useTripSchedule()
  const { places } = useSavedPlaces()
  const { remaining, hasBudget } = useBudgetSummary()

  const editingExpense = options.expenseId ? current.value.expenses.find((e) => e.id === options.expenseId) : undefined
  const isEdit = !!editingExpense

  const amountInput = useAmountInput(editingExpense?.amount ?? 0)

  const initialTarget = (): RecordTarget | null => {
    if (editingExpense) {
      return editingExpense.attractionId
        ? { kind: 'place', id: editingExpense.attractionId }
        : { kind: 'common', id: commonKeyOf(editingExpense) }
    }
    if (options.placeId && places.value.some((p) => p.attractionId === options.placeId)) {
      return { kind: 'place', id: options.placeId }
    }
    return null
  }

  const target = ref<RecordTarget | null>(initialTarget())
  const category = ref<ExpenseCategory>(editingExpense?.category ?? (target.value?.kind === 'common' ? COMMON_DEFAULT_CATEGORY[target.value.id] : 'admission'))
  const date = ref(editingExpense?.date ?? today)
  const memo = ref(editingExpense?.memo ?? '')

  const targetOptions = computed<TargetOption[]>(() => [
    ...places.value.flatMap((p) =>
      p.attractionId
        ? [{
      key: `place:${p.attractionId}`,
      target: { kind: 'place', id: p.attractionId } as RecordTarget,
      name: p.attraction.name,
      sub: p.plannedCost > 0 ? `예상 ${formatWon(p.plannedCost)} · 쓴 돈 ${formatWon(p.spent)}` : `쓴 돈 ${formatWon(p.spent)}`,
      img: p.attraction.image,
      icon: 'pin' as IconName,
          }]
        : [],
    ),
    ...COMMON_COST_ORDER.map((key) => ({
      key: `common:${key}`,
      target: { kind: 'common', id: key } as RecordTarget,
      name: COMMON_COSTS[key].name,
      sub: '여행 공통 비용',
      img: null,
      icon: COMMON_COSTS[key].icon,
    })),
  ])

  const targetKey = computed(() => (target.value ? `${target.value.kind}:${target.value.id}` : null))
  const selectedPlace = computed(() =>
    target.value?.kind === 'place' ? places.value.find((p) => p.attractionId === target.value?.id) : undefined,
  )

  function selectTarget(t: RecordTarget) {
    target.value = t
    if (t.kind === 'common') category.value = COMMON_DEFAULT_CATEGORY[t.id]
    else if (['transport', 'lodging'].includes(category.value)) category.value = 'admission'
  }

  /** 금액 입력 중 실시간 안내 */
  const hint = computed(() => {
    const amount = amountInput.amount.value
    const prevAmount = editingExpense?.amount ?? 0
    const place = selectedPlace.value
    if (place && place.plannedCost > 0) {
      const left = place.plannedCost - (place.spent - (editingExpense?.attractionId === place.attractionId ? prevAmount : 0)) - amount
      return left >= 0 ? `예상 비용에서 ${formatWon(left)} 남아요` : `예상 비용보다 ${formatWon(-left)} 많아요`
    }
    if (hasBudget.value) {
      const left = remaining.value + prevAmount - amount
      return left >= 0 ? `전체 예산에서 ${formatWon(left)} 남아요` : `전체 예산보다 ${formatWon(-left)} 많아요`
    }
    return '예산 없이도 기록할 수 있어요'
  })

  const outOfRange = computed(() => !tripDates.value.includes(date.value))
  const error = ref<string | null>(null)

  function validate(): boolean {
    if (current.value.trip.completed) error.value = '완료한 여행의 소비 기록은 조회만 할 수 있어요.'
    else if (amountInput.amount.value <= 0) error.value = '금액을 입력해 주세요.'
    else if (!target.value) error.value = '어디에 썼는지 골라 주세요.'
    else if (!date.value) error.value = '날짜를 골라 주세요.'
    else if (date.value > today) error.value = '미래 날짜에는 기록할 수 없어요.'
    else error.value = null
    return error.value === null
  }

  function save(): string | null {
    if (!validate() || !target.value) return null
    return tripStore.saveExpense({
      id: editingExpense?.id,
      amount: amountInput.amount.value,
      category: category.value,
      attractionId: target.value.kind === 'place' ? target.value.id : null,
      date: date.value,
      memo: memo.value.trim(),
    })
  }

  return {
    isEdit,
    editingExpense,
    amountInput,
    target,
    targetKey,
    targetOptions,
    selectedPlace,
    selectTarget,
    category,
    date,
    memo,
    today,
    hint,
    outOfRange,
    error,
    save,
  }
}
