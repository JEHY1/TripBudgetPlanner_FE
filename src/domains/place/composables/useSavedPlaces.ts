import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { ATTRACTIONS } from '../mocks'
import type { Attraction, SavedPlace } from '../types'

export interface SavedPlaceView extends SavedPlace {
  attraction: Attraction
  spent: number
  /** 예상 비용 대비 사용 비율 */
  ratio: number
  over: boolean
}

export function findAttraction(id: string): Attraction | undefined {
  return ATTRACTIONS.find((a) => a.id === id)
}

function attractionFromSnapshot(place: SavedPlace, region: string | null): Attraction {
  const catalogAttraction = place.attractionId ? findAttraction(place.attractionId) : undefined
  if (catalogAttraction) {
    return {
      ...catalogAttraction,
      name: place.name,
      address: place.address ?? '',
      image: place.imageUrl,
    }
  }
  return {
    id: place.attractionId ?? place.id,
    region: region ?? '',
    type: '관광지',
    name: place.name,
    description: '',
    image: place.imageUrl,
    address: place.address ?? '',
  }
}

/** 담은 장소 + 관광지 정보 + 장소별 소비 합계 */
export function useSavedPlaces() {
  const { current } = storeToRefs(useTripStore())

  const places = computed<SavedPlaceView[]>(() =>
    current.value.places.map((place) => {
      const spent = place.attractionId
        ? current.value.expenses
            .filter((expense) => expense.attractionId === place.attractionId)
            .reduce((sum, expense) => sum + expense.amount, 0)
        : 0
      const ratio = place.plannedCost > 0 ? spent / place.plannedCost : spent > 0 ? 1 : 0
      return {
        ...place,
        attraction: attractionFromSnapshot(place, current.value.trip.region),
        spent,
        ratio,
        over: place.plannedCost > 0 && spent > place.plannedCost,
      }
    }),
  )

  const savedIds = computed(
    () => new Set(current.value.places.flatMap((place) => (place.attractionId ? [place.attractionId] : []))),
  )

  return { places, savedIds }
}
