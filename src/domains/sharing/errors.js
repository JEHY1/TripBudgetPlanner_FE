import { ApiError } from '@/shared/api/client'
import { OWNER_ONLY_MESSAGE } from '@/domains/trip/types'

/** 서버 오류 `code`별 안내. 내부 코드와 `detail`은 보여 주지 않는다. */
const MESSAGES = {
  TRIP_PERMISSION_DENIED: OWNER_ONLY_MESSAGE,
  OWNER_CANNOT_LEAVE: '여행을 만든 사람은 나갈 수 없어요. 더 쓰지 않으려면 여행을 삭제해 주세요.',
  RESOURCE_NOT_FOUND: '이미 없어졌거나 더는 볼 수 없어요.',
  USER_NOT_FOUND: '이 아이디로 가입한 사람을 찾지 못했어요. 아이디를 정확히 입력했는지 확인해 주세요.',
  CANNOT_INVITE_SELF: '나는 초대할 수 없어요. 함께할 사람의 아이디를 입력해 주세요.',
  ALREADY_MEMBER: '이미 함께하고 있는 사람이에요.',
  INVITATION_ALREADY_PENDING: '이미 초대를 보냈어요. 상대가 답하기를 기다려 주세요.',
  TRIP_MEMBER_LIMIT: '한 여행은 8명까지 함께할 수 있어 자리가 없어요. 답을 기다리는 초대도 인원에 포함돼요.',
  INVITATION_NOT_PENDING: '이미 답한 초대예요.',
  INVITATION_NOT_FOUND: '초대를 찾을 수 없어요. 초대한 사람에게 새 링크를 보내 달라고 해 주세요.',
  INVITATION_ALREADY_USED: '이미 사용한 초대 링크예요. 초대한 사람에게 새 링크를 보내 달라고 해 주세요.',
  INVITATION_EXPIRED: '초대 기간이 지났어요. 초대한 사람에게 다시 초대해 달라고 해 주세요.',
  INVITATION_CANCELLED: '취소된 초대예요. 함께하려면 초대한 사람에게 다시 초대해 달라고 해 주세요.',
  TRIP_SHARING_UNAVAILABLE: '지금은 함께하기를 사용할 수 없어요. 잠시 뒤 다시 시도해 주세요.',
  IDEMPOTENCY_IN_PROGRESS: '앞서 누른 요청을 처리하고 있어요. 잠시 뒤 다시 눌러 주세요.',
  NETWORK_ERROR: '서버에 연결할 수 없어요. 인터넷 연결을 확인하고 다시 시도해 주세요.',
  TIMEOUT: '응답이 늦어지고 있어요. 잠시 뒤 다시 시도해 주세요.',
}

/** 기다릴 시간. 너무 일찍 다시 누르지 않게 올림한다. @param {number | null} seconds */
export function waitText(seconds) {
  if (!seconds) return '잠시'
  if (seconds < 60) return `${Math.ceil(seconds)}초`
  if (seconds < 3600) return `${Math.ceil(seconds / 60)}분`
  return `${Math.ceil(seconds / 3600)}시간`
}

/**
 * 여행 공유 요청의 오류 안내
 * @param {unknown} error
 * @param {string} fallback 알려진 이유가 아닐 때의 안내
 */
export function sharingErrorText(error, fallback) {
  if (!(error instanceof ApiError)) return fallback
  if (error.status === 429) return `요청이 너무 많았어요. ${waitText(error.retryAfterSeconds)} 뒤에 다시 시도해 주세요.`
  return MESSAGES[error.code] ?? fallback
}
