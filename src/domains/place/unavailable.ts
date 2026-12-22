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

/** 장소 쓰기 오류 안내. 분기는 Problem `code`로만 한다. */
export function placeErrorText(cause: unknown, fallback: string): string {
  if (!(cause instanceof ApiError)) return fallback
  if (cause.code === 'TRIP_COMPLETED') return '완료한 여행은 수정할 수 없어요. 여행을 다시 시작해야 고칠 수 있어요.'
  // 412: 스토어가 최신 여행·장소를 다시 불러온 뒤이므로 다시 누르면 새 version으로 보낸다.
  if (cause.status === 412 || cause.code === 'VERSION_CONFLICT') return '여행 정보가 다른 곳에서 바뀌어 최신 정보를 다시 불러왔어요. 확인한 뒤 다시 시도해 주세요.'
  // 428/400 INVALID_IF_MATCH: If-Match 누락·형식 오류(구현 오류). 다시 불러온 뒤 재시도하도록 안내한다.
  if (cause.status === 428 || cause.code === 'INVALID_IF_MATCH') return '여행 정보를 확인하지 못했어요. 화면을 새로고침한 뒤 다시 시도해 주세요.'
  if (cause.status === 404) return '여행이나 장소를 찾을 수 없어요. 목록을 새로고침했어요.'
  if (cause.code === 'NETWORK_ERROR') return '서버에 연결할 수 없어요. 다시 시도해 주세요.'
  if (cause.code === 'IDEMPOTENCY_IN_PROGRESS') return '이전 요청을 처리하고 있어요. 잠시 뒤 다시 시도해 주세요.'
  return fallback
}
