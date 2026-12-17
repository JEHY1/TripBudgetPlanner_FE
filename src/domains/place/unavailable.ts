import { ApiError } from '@/shared/api/client'

/** 비활성(원본에서 숨김·삭제) 관광지 안내 문구(D14) */
export const ATTRACTION_UNAVAILABLE_MESSAGE = '더 이상 제공되지 않는 관광지예요.'

/** 담기 404 뒤 여행 목록 재조회에 실패해 원인을 알 수 없을 때의 안내(비활성으로 단정하지 않음) */
export const ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE = '장소를 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.'

/** 관광지 상세 조회(`GET /attractions/{id}`)의 404는 비활성이거나 없는 관광지다. */
export function isAttractionGoneError(cause: unknown): boolean {
  return cause instanceof ApiError && cause.status === 404
}

/** 담기 404의 원인. `unknown`은 여행 목록을 다시 불러오지 못해 원인을 판단할 수 없는 경우다. */
export type AddPlaceNotFoundCause = 'attraction-gone' | 'trip-gone' | 'unknown'

/**
 * 담기(`POST /trips/{tripId}/places`)의 404는 여행이 사라졌거나 관광지가 비활성인 경우다.
 * 스토어가 404 뒤 여행 목록을 새로 불러오므로, 재조회에 성공했고 여행이 아직 목록에 있으면 관광지 쪽 404로 본다.
 * 재조회에 실패했으면 비활성으로 단정하지 않는다(`unknown`). 404가 아니면 null.
 */
export function classifyAddPlaceNotFound(
  cause: unknown,
  state: { tripListRefreshed: boolean; tripStillListed: boolean },
): AddPlaceNotFoundCause | null {
  if (!isAttractionGoneError(cause)) return null
  if (!state.tripListRefreshed) return 'unknown'
  return state.tripStillListed ? 'attraction-gone' : 'trip-gone'
}
