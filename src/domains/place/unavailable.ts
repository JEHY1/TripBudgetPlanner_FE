import { ApiError } from '@/shared/api/client'

/** 비활성(원본에서 숨김·삭제) 관광지 안내 문구(D14) */
export const ATTRACTION_UNAVAILABLE_MESSAGE = '더 이상 제공되지 않는 관광지예요.'

/** 관광지 상세 조회(`GET /attractions/{id}`)의 404는 비활성이거나 없는 관광지다. */
export function isAttractionGoneError(cause: unknown): boolean {
  return cause instanceof ApiError && cause.status === 404
}

/**
 * 담기(`POST /trips/{tripId}/places`)의 404는 여행이 사라졌거나 관광지가 비활성인 경우다.
 * 스토어가 404 뒤 여행 목록을 새로 불러오므로, 여행이 아직 목록에 있으면 관광지 쪽 404로 본다.
 */
export function isAddPlaceAttractionGone(cause: unknown, tripStillListed: boolean): boolean {
  return isAttractionGoneError(cause) && tripStillListed
}
