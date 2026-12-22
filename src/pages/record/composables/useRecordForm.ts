import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { usePinnedTrip } from '@/domains/trip/composables/usePinnedTrip'
import { useTripSchedule } from '@/domains/trip/composables/useTripSchedule'
import { useSavedPlaces } from '@/domains/place/composables/useSavedPlaces'
import { useBudgetSummary } from '@/domains/budget/composables/useBudgetSummary'
import { commonKeyOf } from '@/domains/expense/composables/useExpenseRows'
import { useExpenseCategory } from '@/domains/expense/composables/useExpenseCategory'
import { COMMON_COSTS, COMMON_COST_ORDER } from '@/domains/expense/constants'
import type { CommonCostKey, ExpenseCategory } from '@/domains/expense/types'
import { useAmountInput } from '@/shared/composables/useAmountInput'
import type { IconName } from '@/shared/components/icon/icons'
import { formatWon } from '@/shared/utils/format'
import { ApiError } from '@/shared/api/client'
import { createIdempotencyKeyHolder, type IdempotencyKeySnapshot } from '@/shared/api/idempotency'
import { useFieldError } from '@/shared/composables/useFieldError'
import type { ExpenseCreateInput, ExpenseUpdateInput } from '@/domains/expense/api'

export type RecordTarget = { kind: 'place'; id: string } | { kind: 'common'; id: CommonCostKey }

/** 저장 오류가 가리키는 입력 항목 */
export type RecordField = 'amount' | 'target' | 'category' | 'date' | 'memo'

/** 세션이 만료되거나 새로고침할 때 보관하는 작성 내용 */
export interface RecordDraft {
  amount: number
  target: RecordTarget | null
  category: ExpenseCategory
  /** 직접 고른 유형. 고르지 않았으면 null, 이 값이 생기기 전에 보관한 내용에는 없다. */
  chosenCategory?: ExpenseCategory | null
  date: string
  memo: string
  idempotency: IdempotencyKeySnapshot
}

export interface TargetOption {
  key: string
  target: RecordTarget
  name: string
  sub: string
  img: string | null
  icon: IconName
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
  const { changed: tripChanged } = usePinnedTrip()
  /** 고치기 시작한 소비의 버전. 그 사이 다시 읽어 버전이 바뀌었으면 덮어쓰기 전에 한 번 알린다. */
  let baseVersion = editingExpense?.version

  const amountInput = useAmountInput(editingExpense?.amount ?? 0)

  const initialTarget = (): RecordTarget | null => {
    if (editingExpense) {
      return editingExpense.tripPlaceId
        ? { kind: 'place', id: editingExpense.tripPlaceId }
        : { kind: 'common', id: commonKeyOf(editingExpense) }
    }
    if (options.placeId && places.value.some((p) => p.id === options.placeId)) {
      return { kind: 'place', id: options.placeId }
    }
    return null
  }

  const target = ref<RecordTarget | null>(initialTarget())
  const categoryChoice = useExpenseCategory('admission', editingExpense?.category ?? null)
  const { category } = categoryChoice
  const date = ref(editingExpense?.spentOn ?? today)
  const memo = ref(editingExpense?.memo ?? '')

  const targetOptions = computed<TargetOption[]>(() => [
    ...places.value.map((p) => ({
      key: `place:${p.id}`,
      target: { kind: 'place', id: p.id } as RecordTarget,
      name: p.attraction.name,
      sub:
        p.plannedCost !== null
          ? `예상 ${formatWon(p.plannedCost)} · 쓴 돈 ${formatWon(p.spent)}`
          : `쓴 돈 ${formatWon(p.spent)}`,
      img: p.attraction.image,
      icon: (p.performanceId ? 'ticket' : 'pin') as IconName,
    })),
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
    target.value?.kind === 'place' ? places.value.find((p) => p.id === target.value?.id) : undefined,
  )

  const attractionIdOf = (placeId: string) => places.value.find((p) => p.id === placeId)?.attractionId ?? null
  const performanceIdOf = (placeId: string) => places.value.find((p) => p.id === placeId)?.performanceId ?? null

  function selectTarget(t: RecordTarget) {
    target.value = t
    categoryChoice.followTarget(t.kind === 'common' ? t : { kind: 'place', attractionId: attractionIdOf(t.id), performanceId: performanceIdOf(t.id) })
  }
  // 장소에서 바로 들어온 새 기록도 장소 종류에 맞춘다. 수정은 저장된 유형을 그대로 둔다.
  if (!isEdit && target.value) selectTarget(target.value)

  /** 금액 입력 중 실시간 안내 */
  const hint = computed(() => {
    const amount = amountInput.amount.value
    const prevAmount = editingExpense?.amount ?? 0
    const place = selectedPlace.value
    if (place && place.plannedCost !== null && place.plannedCost > 0) {
      const left = place.plannedCost - (place.spent - (editingExpense?.tripPlaceId === place.id ? prevAmount : 0)) - amount
      return left >= 0 ? `예상 비용에서 ${formatWon(left)} 남아요` : `예상 비용보다 ${formatWon(-left)} 많아요`
    }
    if (hasBudget.value) {
      const left = remaining.value + prevAmount - amount
      return left >= 0 ? `전체 예산에서 ${formatWon(left)} 남아요` : `전체 예산보다 ${formatWon(-left)} 많아요`
    }
    return '예산 없이도 기록할 수 있어요'
  })

  const outOfRange = computed(() => !tripDates.value.includes(date.value))
  const { message: error, field: errorField, set: setError, clear: clearError, resolve, reveal } = useFieldError<RecordField>()
  // 문제 항목을 고치면 안내를 바로 지운다. 저장 실패 처리에서 장소를 비우는 것은 고친 것이 아니다.
  watch(amountInput.amount, () => resolve('amount'), { flush: 'sync' })
  watch(target, (next) => next && resolve('target'), { flush: 'sync' })
  watch(category, () => resolve('category'), { flush: 'sync' })
  watch(date, () => resolve('date'), { flush: 'sync' })
  watch(memo, () => resolve('memo'), { flush: 'sync' })
  const pending = ref(false)
  /** 사용자 제출 1건 = 키 1개. 같은 본문 재제출(결과 불확실)에만 같은 키를 다시 쓴다. */
  const idempotency = createIdempotencyKeyHolder()

  function validate(): boolean {
    clearError()
    if (current.value.trip.status === 'COMPLETED') setError('완료한 여행의 소비 기록은 조회만 할 수 있어요.')
    else if (amountInput.amount.value <= 0) setError('금액을 입력해 주세요.', 'amount')
    else if (!target.value) setError('어디에 썼는지 골라 주세요.', 'target')
    else if (!date.value) setError('날짜를 골라 주세요.', 'date')
    else if (date.value > today) setError('미래 날짜에는 기록할 수 없어요.', 'date')
    return error.value === null
  }

  /** 작성하던 여행이 사라져 다른 여행으로 바뀌었으면 저장하지 않는다. */
  function assertSameTrip() {
    if (tripChanged.value) throw new ApiError(404, 'RESOURCE_NOT_FOUND')
  }

  /** 고치는 사이 다른 사람이 바꾼 것을 뒤에서 읽어 왔으면 412와 같게 알린다. */
  function assertNotChangedSince(expenseId: string) {
    const latest = current.value.expenses.find((item) => item.id === expenseId)
    if (latest && latest.version !== baseVersion) throw new ApiError(412, 'VERSION_CONFLICT')
  }

  function requestBody(): ExpenseCreateInput {
    const memoText = memo.value.trim()
    return {
      tripPlaceId: target.value?.kind === 'place' ? target.value.id : null,
      category: category.value,
      amount: amountInput.amount.value,
      spentOn: date.value,
      memo: memoText ? memoText : null,
    }
  }

  /** 수정은 바뀐 필드만 보낸다(PATCH는 보낸 필드만 대입). */
  function changedFields(body: ExpenseCreateInput): ExpenseUpdateInput {
    const base = tripStore.current.expenses.find((item) => item.id === editingExpense?.id) ?? editingExpense
    if (!base) return body
    const patch: ExpenseUpdateInput = {}
    if (body.tripPlaceId !== base.tripPlaceId) patch.tripPlaceId = body.tripPlaceId
    if (body.category !== base.category) patch.category = body.category
    if (body.amount !== base.amount) patch.amount = body.amount
    if (body.spentOn !== base.spentOn) patch.spentOn = body.spentOn
    if ((body.memo ?? '') !== base.memo) patch.memo = body.memo
    return patch
  }

  const FIELD_MESSAGES: Record<string, string> = {
    amount: '금액을 다시 확인해 주세요.',
    spentOn: '날짜를 다시 확인해 주세요.',
    category: '소비 유형을 다시 골라 주세요.',
    tripPlaceId: '어디에 썼는지 다시 골라 주세요.',
    memo: '메모는 500자까지 쓸 수 있어요.',
  }

  const FIELD_OF_REQUEST: Record<string, RecordField> = {
    amount: 'amount',
    spentOn: 'date',
    category: 'category',
    tripPlaceId: 'target',
    memo: 'memo',
  }

  /** 서버 오류가 특정 입력 항목 때문이면 그 항목 */
  function fieldFor(failure: unknown): RecordField | null {
    if (!(failure instanceof ApiError)) return null
    if (failure.code === 'EXPENSE_DATE_IN_FUTURE') return 'date'
    if (failure.code === 'INVALID_TRIP_PLACE') return 'target'
    if (failure.code !== 'VALIDATION_ERROR') return null
    const field = Object.keys(failure.fieldErrors()).find((key) => key in FIELD_OF_REQUEST)
    return field ? FIELD_OF_REQUEST[field] : null
  }

  /** 오류 `code`별 안내. 결과가 불확실한 오류만 같은 키를 남겨 재제출을 안전하게 한다. */
  function messageFor(failure: unknown): string {
    if (!(failure instanceof ApiError)) return '저장하지 못했어요. 다시 시도해 주세요.'
    switch (failure.code) {
      case 'EXPENSE_DATE_IN_FUTURE':
        return '미래 날짜에는 기록할 수 없어요.'
      case 'INVALID_TRIP_PLACE':
        target.value = null
        return '선택한 장소가 여행에서 빠졌어요. 장소 목록을 새로 불러왔으니 다시 골라 주세요.'
      case 'VALIDATION_ERROR': {
        const field = Object.keys(failure.fieldErrors()).find((key) => key in FIELD_MESSAGES)
        return field ? FIELD_MESSAGES[field] : '입력한 내용을 다시 확인해 주세요.'
      }
      case 'TRIP_COMPLETED':
        return '완료한 여행이라 기록할 수 없어요. 여행을 다시 시작해야 기록할 수 있어요.'
      case 'VERSION_CONFLICT':
        return '다른 곳에서 이 기록이 바뀌었어요. 최신 내용을 불러왔으니 다시 저장하면 지금 입력한 내용으로 바뀌어요.'
      case 'RESOURCE_NOT_FOUND':
        return isEdit ? '이미 삭제된 기록이에요.' : '여행을 찾을 수 없어요. 목록을 새로 불러왔어요.'
      case 'IDEMPOTENCY_KEY_REUSED':
        return '같은 요청이 다른 내용으로 처리된 적이 있어요. 내역을 확인한 뒤 다시 기록해 주세요.'
      case 'IDEMPOTENCY_IN_PROGRESS':
        return '아직 저장 중이에요. 잠시 후 다시 눌러 주세요.'
      case 'NETWORK_ERROR':
        return '연결이 불안정해 저장 결과를 확인하지 못했어요. 다시 누르면 같은 기록으로 안전하게 다시 보내요.'
      default:
        if (failure.status >= 500 || failure.status === 429) {
          return '서버가 잠시 응답하지 않아요. 다시 누르면 같은 기록으로 안전하게 다시 보내요.'
        }
        return '저장하지 못했어요. 다시 시도해 주세요.'
    }
  }

  /** 저장 성공 시 소비 ID, 실패 시 null (오류는 `error`에 남는다) */
  async function save(): Promise<string | null> {
    if (pending.value || !validate() || !target.value) return null
    pending.value = true
    try {
      await categoryChoice.settle()
      assertSameTrip()
      const body = requestBody()
      if (editingExpense) {
        assertNotChangedSince(editingExpense.id)
        const saved = await tripStore.updateExpense(editingExpense.id, changedFields(body))
        return saved.id
      }
      const created = await tripStore.createExpense(body, idempotency.keyFor(body))
      idempotency.reset()
      return created.id
    } catch (failure) {
      // 결과가 불확실하면 키를 남겨 같은 본문 재제출이 같은 결과를 받게 한다.
      if (!(failure instanceof ApiError) || !isUncertain(failure)) idempotency.reset()
      baseVersion = current.value.expenses.find((item) => item.id === editingExpense?.id)?.version ?? baseVersion
      setError(messageFor(failure), fieldFor(failure))
      return null
    } finally {
      pending.value = false
    }
  }

  function isUncertain(failure: ApiError) {
    return failure.status === 0 || failure.status >= 500 || failure.status === 429 || failure.code === 'IDEMPOTENCY_IN_PROGRESS'
  }

  function inputs() {
    return {
      amount: amountInput.amount.value,
      target: target.value,
      // 장소 종류에 맞춰 저절로 바뀐 유형은 작성한 내용으로 보지 않는다.
      chosenCategory: categoryChoice.chosen.value,
      date: date.value,
      memo: memo.value,
    }
  }
  const untouched = JSON.stringify(inputs())

  /** 처음 화면에서 바뀐 입력이 있는지 */
  function isDirty() {
    return JSON.stringify(inputs()) !== untouched
  }

  function snapshot(): RecordDraft {
    return { ...inputs(), category: category.value, idempotency: idempotency.snapshot() }
  }

  /** 보관한 작성 내용을 되돌린다. 그 사이 여행에서 빠진 장소는 고르지 않은 상태로 둔다. */
  function restore(draft: RecordDraft) {
    amountInput.set(draft.amount)
    const placeId = draft.target?.kind === 'place' ? draft.target.id : null
    target.value = placeId && !places.value.some((place) => place.id === placeId) ? null : draft.target
    date.value = draft.date
    memo.value = draft.memo
    idempotency.restore(draft.idempotency)
    // 결과를 모르는 요청이 남아 있으면 같은 본문으로 다시 보내야 하므로 유형을 다시 찾지 않는다.
    const lookUpId = placeId && !draft.idempotency.key ? attractionIdOf(placeId) : null
    categoryChoice.restore(draft.category, draft.chosenCategory, lookUpId)
  }

  return {
    isEdit,
    editingExpense,
    amountInput,
    target,
    targetKey,
    targetOptions,
    /** 담은 공연이 있으면 출처를 함께 표시한다 */
    hasPerformance: computed(() => places.value.some((p) => p.performanceId)),
    selectedPlace,
    selectTarget,
    category,
    chooseCategory: categoryChoice.choose,
    date,
    memo,
    today,
    hint,
    outOfRange,
    error,
    errorField,
    revealError: reveal,
    pending,
    save,
    isDirty,
    snapshot,
    restore,
  }
}
