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

/** 담은 장소 + 관광지 정보 + 장소별 소비 합계 */
export function useSavedPlaces() {
  const { current } = storeToRefs(useTripStore())

  const places = computed<SavedPlaceView[]>(() =>
    current.value.places.flatMap((place) => {
      const attraction = findAttraction(place.attractionId)
      if (!attraction) return []
      const spent = current.value.expenses
        .filter((e) => e.attractionId === place.attractionId)
        .reduce((sum, e) => sum + e.amount, 0)
      const ratio = place.plannedCost > 0 ? spent / place.plannedCost : spent > 0 ? 1 : 0
      return [{ ...place, attraction, spent, ratio, over: place.plannedCost > 0 && spent > place.plannedCost }]
    }),
  )

  const savedIds = computed(() => new Set(current.value.places.map((p) => p.attractionId)))

  return { places, savedIds }
}
