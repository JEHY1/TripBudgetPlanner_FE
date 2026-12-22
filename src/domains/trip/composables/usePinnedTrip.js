import { computed, ref, watch } from 'vue'
import { useTripStore } from '../stores/tripStore'

/**
 * 입력 화면을 연 여행을 붙잡아 둔다. 작성하는 사이 그 여행이 사라져 다른 여행으로 바뀌어도
 * 다른 여행에 저장하지 않게 한다. 여행을 아직 못 불러왔으면 처음 불러온 여행으로 정한다.
 */
export function usePinnedTrip() {
  const trips = useTripStore()
  const tripId = ref(trips.trip.id)
  watch(
    () => trips.trip.id,
    (id) => {
      if (!tripId.value) tripId.value = id
    },
    { flush: 'sync' },
  )
  /** 지금 앱의 여행이 이 화면을 연 여행과 다르다. */
  const changed = computed(() => !!tripId.value && tripId.value !== trips.trip.id)
  return { tripId, changed }
}
