export type PlaceType = '역사·문화' | '거리·맛집' | '자연·산책'

/** 탐색 목록의 관광지 (TourAPI 를 가정한 가상 데이터) */
export interface Attraction {
  id: string
  region: string
  type: string
  name: string
  description: string
  image: string | null
  address: string
}

/** 여행에 담은 장소 */
export interface SavedPlace {
  id: string
  attractionId: string | null
  name: string
  address: string | null
  imageUrl: string | null
  /** 장소별 예상 비용(나의 계획) */
  plannedCost: number
  visitedOn: string | null // YYYY-MM-DD
}
