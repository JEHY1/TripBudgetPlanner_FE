import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { ApiError } from '@/shared/api/client'
import { getReportSummary, type ReportSummaryDto } from '../api'

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isNullableInt(value: unknown) {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value))
}

/** 계약 `ReportSummary`의 핵심 모양을 확인한다. */
export function validateSummary(dto: ReportSummaryDto): ReportSummaryDto {
  const rowsValid = (rows: unknown) =>
    Array.isArray(rows) &&
    rows.every((row) => row && typeof row === 'object' && isNonNegativeInt(row.amount) && isNonNegativeInt(row.count))
  const valid =
    !!dto &&
    typeof dto.asOf === 'string' &&
    isNonNegativeInt(dto.spentTotal) &&
    isNullableInt(dto.initialBudget) &&
    isNullableInt(dto.currentBudget) &&
    isNullableInt(dto.remaining) &&
    (dto.spentRate === null || typeof dto.spentRate === 'number') &&
    isNullableInt(dto.initialBudgetDiff) &&
    !!dto.today &&
    rowsValid(dto.byCategory) &&
    rowsValid(dto.byPlace) &&
    rowsValid(dto.byDay) &&
    dto.byPlace.every((row) => typeof row.name === 'string' && (row.tripPlaceId === null) === (row.commonCostType !== null)) &&
    dto.byDay.every((row) => typeof row.outsideTrip === 'boolean' && (row.date === null) === row.outsideTrip) &&
    isNonNegativeInt(dto.remainingDays) &&
    isNullableInt(dto.dailyRecommendedAmount)
  if (!valid) throw new Error('INVALID_REPORT_RESPONSE')
  return dto
}

/**
 * 현재 여행의 실시간 리포트 요약 (`GET /reports/summary`).
 * 여행이 바뀌거나 소비 원장이 바뀌면 다시 받는다.
 */
export function useReportSummary() {
  const tripStore = useTripStore()
  const { trip, current } = storeToRefs(tripStore)
  const summary = ref<ReportSummaryDto | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  let requestId = 0

  async function load() {
    const tripId = trip.value.id
    if (!tripId) return
    const id = ++requestId
    loading.value = true
    error.value = null
    try {
      const result = validateSummary(await getReportSummary(tripId))
      if (id !== requestId) return
      summary.value = result
    } catch (failure) {
      if (id !== requestId) return
      error.value = failure instanceof ApiError ? failure.code : failure instanceof Error ? failure.message : 'UNKNOWN_ERROR'
      if (failure instanceof ApiError && failure.code === 'RESOURCE_NOT_FOUND') void tripStore.refreshTripList().catch(() => undefined)
    } finally {
      if (id === requestId) loading.value = false
    }
  }

  /** 소비 추가·수정·삭제를 감지하는 서명 */
  const ledgerSignature = computed(() =>
    current.value.expenses.map((expense) => `${expense.id}:${expense.version}`).join(','),
  )

  watch(
    () => trip.value.id,
    () => {
      summary.value = null
      void load()
    },
    { immediate: true },
  )
  watch([ledgerSignature, () => trip.value.version], () => void load())

  return { summary, loading, error, load }
}
