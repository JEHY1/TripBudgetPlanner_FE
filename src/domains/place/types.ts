/** 탐색 목록의 관광지 (`/attractions` 응답을 화면용으로 바꾼 값) */
export interface Attraction {
  id: string
  regionId: string | null
  /** `/regions`로 바꾼 지역 이름 */
  region: string | null
  typeId: string | null
  /** `/attraction-types`로 바꾼 유형 이름 */
  type: string | null
  name: string
  /** null이면 소개 영역을 숨긴다 */
  description: string | null
  image: string | null
  address: string | null
}

/** 여행에 담은 장소 (`TripPlace` 스냅샷). 관광지와 공연 중 하나다. */
export interface SavedPlace {
  /** tripPlaceId */
  id: string
  /** 관광지일 때만 있다. 공연과 번호가 겹칠 수 있어 다른 ID로 대신하지 않는다. */
  attractionId: string | null
  /** 공연일 때만 있다. 공연 기능 전의 응답에는 없으므로 null로 바꿔 둔다. */
  performanceId: string | null
  name: string
  address: string | null
  imageUrl: string | null
  /** 장소별 예상 비용(나의 계획). null = 미정 */
  plannedCost: number | null
  visitedOn: string | null // YYYY-MM-DD
  sortOrder: number
}
