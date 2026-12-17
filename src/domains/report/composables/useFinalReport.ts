import { ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { ApiError } from '@/shared/api/client'
import { getFinalReport, type ReportDto } from '../api'
import { validateSummary } from './useReportSummary'

/**
 * 완료한 여행의 최종 리포트(`GET /trips/{tripId}/reports?kind=final`).
 * 서버가 완료와 같은 트랜잭션에서 한 번만 만들고, 재개 후 다시 완료해도 새로 만들지 않는다.
 * 여행이 완료 상태일 때만 불러오고, 없으면 `report`는 null로 둔다.
 */
export function useFinalReport() {
  const { trip } = storeToRefs(useTripStore())
  const report = ref<ReportDto | null>(null)
  /** 한 번이라도 응답을 받았는지 (null 응답과 아직 모름을 구분) */
  const loaded = ref(false)
  const loading = ref(false)
  const error = ref<string | null>(null)
  let requestId = 0

  async function load() {
    const tripId = trip.value.id
    const id = ++requestId
    if (!tripId || trip.value.status !== 'COMPLETED') {
      report.value = null
      loaded.value = false
      error.value = null
      loading.value = false
      return
    }
    loading.value = true
    error.value = null
    try {
      const result = await getFinalReport(tripId)
      if (result) validateSummary(result.numericSnapshot)
      if (id !== requestId) return
      report.value = result
      loaded.value = true
    } catch (failure) {
      if (id !== requestId) return
      error.value = failure instanceof ApiError ? failure.code : failure instanceof Error ? failure.message : 'UNKNOWN_ERROR'
    } finally {
      if (id === requestId) loading.value = false
    }
  }

  watch(
    () => [trip.value.id, trip.value.status] as const,
    () => {
      report.value = null
      loaded.value = false
      void load()
    },
    { immediate: true },
  )

  return { report, loaded, loading, error, load }
}
