import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import type { Attraction, SavedPlace } from '../types'
import { isOverBudget } from '@/domains/budget/overBudget'
import { visitReferenceDate, visitStateOf, type VisitState } from '../visit'

/** 담을 때의 이름과 사진. 공연처럼 관광지가 아니면 `id`가 null이다. */
export type SavedAttraction = Omit<Attraction, 'id'> & { id: string | null }

export interface SavedPlaceView extends SavedPlace {
  attraction: SavedAttraction
  spent: number
  /** 예상 비용 대비 사용 비율 */
  ratio: number
  over: boolean
  /** 방문 예정 / 방문함 (`visitStateOf`) */
  visit: VisitState
}

/** 담은 장소는 저장 시점 스냅샷(name/address/imageUrl)으로 표시한다. */
function attractionFromSnapshot(place: SavedPlace, regionId: string | null, region: string | null): SavedAttraction {
  return {
    // 공연과 장소의 번호는 관광지 번호와 겹칠 수 있어 대신 쓰지 않는다.
    id: place.attractionId,
    regionId,
    region,
    typeId: null,
    type: null,
    name: place.name,
    description: null,
    image: place.imageUrl,
    address: place.address,
  }
}

/** 담은 장소(관광지와 공연) + 저장한 이름과 사진 + 장소별 소비 합계 */
export function useSavedPlaces() {
  const { current } = storeToRefs(useTripStore())

  const places = computed<SavedPlaceView[]>(() =>
    current.value.places.map((place) => {
      const spent = current.value.expenses
        .filter((expense) => expense.tripPlaceId === place.id)
        .reduce((sum, expense) => sum + expense.amount, 0)
      const plan = place.plannedCost ?? 0
      const ratio = plan > 0 ? spent / plan : spent > 0 ? 1 : 0
      return {
        ...place,
        attraction: attractionFromSnapshot(place, current.value.trip.regionId, current.value.trip.region),
        spent,
        ratio,
        over: isOverBudget(spent, place.plannedCost),
        visit: visitStateOf(place.visitedOn, visitReferenceDate(current.value.trip)),
      }
    }),
  )

  const savedIds = computed(
    () => new Set(current.value.places.flatMap((place) => (place.attractionId ? [place.attractionId] : []))),
  )

  return { places, savedIds }
}
