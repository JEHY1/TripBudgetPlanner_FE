import { computed, ref, watch } from 'vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { isTripCompleted } from '@/domains/trip/types'
import { ApiError } from '@/shared/api/client'
import { useToast } from '@/shared/composables/useToast'
import { formatWon } from '@/shared/utils/format'
import { placeErrorText } from '../unavailable'
import { visitReferenceDate, visitStateOf } from '../visit'

/**
 * 담은 장소의 방문일 저장과 여행에서 빼기. 관광지 상세와 공연 상세가 함께 쓴다.
 * @param {() => import('./useSavedPlaces').SavedPlaceView | undefined} getSaved 지금 보는 담은 장소
 * @param {{ onRemoved: () => void }} options
 */
export function useSavedPlaceActions(getSaved, { onRemoved }) {
  const tripStore = useTripStore()
  const toast = useToast()
  const saved = computed(getSaved)
  const completed = computed(() => isTripCompleted(tripStore.trip))
  const mutating = ref(false)
  const error = ref(/** @type {string | null} */ (null))

  /* ---------- 방문일 ---------- */

  const visitedOn = ref('')
  watch(
    () => saved.value?.visitedOn,
    (date) => {
      visitedOn.value = date ?? ''
    },
    { immediate: true },
  )

  async function saveVisit() {
    if (!saved.value || mutating.value || completed.value) return
    const date = visitedOn.value || null
    if (date && (date < tripStore.trip.startDate || date > tripStore.trip.endDate)) {
      error.value = '방문일은 여행 기간 안에서 선택해 주세요.'
      return
    }
    mutating.value = true
    error.value = null
    try {
      await tripStore.setVisited(saved.value.id, date)
      toast.show(
        !date
          ? '방문일을 지웠어요.'
          : visitStateOf(date, visitReferenceDate(tripStore.trip)) === 'planned'
            ? '방문 예정일을 저장했어요.'
            : '방문일을 저장했어요.',
      )
    } catch (cause) {
      error.value =
        cause instanceof ApiError && cause.code === 'VISIT_DATE_OUTSIDE_TRIP'
          ? '방문일은 여행 기간 안에서 선택해 주세요.'
          : placeErrorText(cause, '방문일을 저장하지 못했어요. 다시 시도해 주세요.')
    } finally {
      mutating.value = false
    }
  }

  /* ---------- 여행에서 빼기 (확인 뒤 실행) ---------- */

  const askingRemove = ref(false)
  /** 확인 시트를 보여 줄 때. 그 사이 빠졌거나 완료한 여행이면 보여 주지 않는다. */
  const confirmingRemove = computed(() => askingRemove.value && !!saved.value && !completed.value)

  /**
   * 장소 빼기는 소프트 삭제다: 소비는 장소 이름과 함께 남고, 예상 비용·방문일은 같은 장소를
   * 다시 담으면 돌아온다(openapi `DELETE /places/{id}`, `POST /places`의 복원).
   */
  const keptExpenseText = computed(() => {
    const keeps = '지워지지 않아요. 내역과 쓴 돈 합계, 리포트에 장소 이름으로 그대로 남아요.'
    if (tripStore.current.expensesError) return `이 장소에 기록한 소비가 있다면 ${keeps}`
    const count = tripStore.current.expenses.filter((item) => item.tripPlaceId === saved.value?.id).length
    return count > 0 ? `이 장소에 기록한 소비 ${count}건(${formatWon(saved.value?.spent ?? 0)})은 ${keeps}` : null
  })
  const removedPlanText = computed(() => {
    const items = [
      saved.value && saved.value.plannedCost !== null ? '예상 비용' : null,
      saved.value?.visitedOn ? '방문일' : null,
    ].filter(Boolean)
    return items.length ? `저장한 ${items.join('과 ')}도 함께 빠져요. 같은 장소를 다시 담으면 돌아와요.` : null
  })

  function askRemove() {
    error.value = null
    askingRemove.value = true
  }

  function cancelRemove() {
    error.value = null
    askingRemove.value = false
  }

  async function remove() {
    if (!saved.value || mutating.value || completed.value) return
    const { id, name, performanceId } = saved.value
    mutating.value = true
    error.value = null
    try {
      await tripStore.removePlace(id)
      toast.show(`‘${name}’ ${performanceId ? '공연을' : '장소를'} 내 여행에서 뺐어요.`)
      onRemoved()
    } catch (cause) {
      error.value = placeErrorText(cause, '장소를 제거하지 못했어요. 다시 시도해 주세요.')
    } finally {
      mutating.value = false
    }
  }

  return {
    mutating,
    error,
    visitedOn,
    saveVisit,
    confirmingRemove,
    keptExpenseText,
    removedPlanText,
    askRemove,
    cancelRemove,
    remove,
  }
}
