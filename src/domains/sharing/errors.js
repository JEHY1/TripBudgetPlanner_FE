import { ApiError } from '@/shared/api/client'
import { OWNER_ONLY_MESSAGE } from '@/domains/trip/types'

/** 서버 오류 `code`별 안내. 내부 코드와 `detail`은 보여 주지 않는다. */
const MESSAGES = {
  TRIP_PERMISSION_DENIED: OWNER_ONLY_MESSAGE,
  OWNER_CANNOT_LEAVE: '여행을 만든 사람은 나갈 수 없어요. 더 쓰지 않으려면 여행을 삭제해 주세요.',
  RESOURCE_NOT_FOUND: '이미 없어졌거나 더는 볼 수 없어요.',
  NETWORK_ERROR: '서버에 연결할 수 없어요. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  TIMEOUT: '응답이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요.',
}

/**
 * 여행 공유 요청의 오류 안내
 * @param {unknown} error
 * @param {string} fallback 알려진 이유가 아닐 때의 안내
 */
export function sharingErrorText(error, fallback) {
  return (error instanceof ApiError && MESSAGES[error.code]) || fallback
}
