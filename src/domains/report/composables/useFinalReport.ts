import { ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { ApiError } from '@/shared/api/client'
import { getFinalReport, type ReportDto } from '../api'
import { validateSummary } from './useReportSummary'

/**
 * 완료한 여행의 최종 리포트(`GET /trips/{tripId}/reports?kind=final`).
 * 서버가 완료와 같은 트랜잭션에서 만들고, 재개 후 다시 완료하면 그 시점의 집계로 바꾼다.
 * 그래서 저장해 두지 않고, 여행이 완료 상태일 때마다 불러온다. 없으면 `report`는 null로 둔다.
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
    // 다른 기기에서 다시 결산했으면 상태는 같고 완료 시각만 바뀐다.
    [() => trip.value.id, () => trip.value.status, () => trip.value.completedAt],
    () => {
      report.value = null
      loaded.value = false
      void load()
    },
    { immediate: true },
  )

  return { report, loaded, loading, error, load }
}
