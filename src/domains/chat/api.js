import { apiRequest, limitRequest } from '@/shared/api/client'

/**
 * 답 하나를 기다리는 시간. 서버는 최대 60초쯤 걸리고 그 앞에 토큰 갱신이 끼어들 수 있어
 * 계약의 최소 75초보다 길게 둔다. 이 요청에만 쓴다.
 */
export const CHAT_ANSWER_LIMIT_MS = 90_000

/** "여행 없음" 대화를 뜻하는 `tripId` 조회 값 */
const NO_TRIP = 'none'

/** @param {unknown} valid */
function assertResponse(valid) {
  if (!valid) throw new Error('INVALID_API_RESPONSE')
}

/** @param {unknown} value */
const isText = (value) => typeof value === 'string'

/**
 * 화면이 믿고 그릴 수 있는 질문·답 하나로 맞춘다.
 * @param {any} dto
 */
function toMessage(dto) {
  assertResponse(dto && isText(dto.id) && isText(dto.question) && isText(dto.answer))
  return {
    ...dto,
    places: (dto.places ?? []).filter((/** @type {any} */ card) => isText(card?.attractionId) && isText(card.name)),
    notices: dto.notices ?? [],
    sources: (dto.sources ?? []).filter((/** @type {any} */ source) => isText(source?.label)),
  }
}

/** @param {string | null} cursor */
const pageQuery = (cursor) => (cursor ? `?limit=20&cursor=${encodeURIComponent(cursor)}` : '?limit=20')

/** @param {string} id */
const conversationPath = (id) => `/chat/conversations/${encodeURIComponent(id)}`

/**
 * 지금 쓸 수 있는지, 남은 횟수, 빠른 질문
 * @param {AbortSignal} signal
 */
export async function getChatStatus(signal) {
  const status = await apiRequest('/chat/status', { signal })
  assertResponse(status && typeof status.available === 'boolean' && Number.isInteger(status.usage?.remaining))
  return { ...status, quickQuestions: status.quickQuestions ?? [] }
}

/**
 * 질문 하나를 보낸다. 같은 키에는 처음 보낸 본문만 다시 보내야 한다.
 * `conversationId`가 null이어도 그 여행의 대화가 이미 있으면 서버가 그 대화에 잇는다.
 * 대화와 `tripId`의 여행이 다르면 409 `CHAT_TRIP_MISMATCH`.
 * @param {{ conversationId: string | null, tripId: string | null, message: string }} body
 * @param {string} idempotencyKey
 * @param {AbortSignal} signal 로그아웃 등으로 세션이 끝나면 끊는다
 */
export async function sendChatMessage(body, idempotencyKey, signal) {
  const result = await limitRequest(
    CHAT_ANSWER_LIMIT_MS,
    (limited) =>
      apiRequest('/chat/messages', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': idempotencyKey },
        signal: limited,
      }),
    signal,
  )
  assertResponse(isText(result?.conversation?.id))
  return { ...result, message: toMessage(result.message) }
}

/**
 * 한 여행의 대화. 여행마다 하나뿐이고, 아직 없으면 null이다.
 * 없거나 삭제된 여행이면 404(`errors[0].field`가 `tripId`)로 실패한다.
 * @param {string | null} tripId null이면 "여행 없음" 대화
 * @param {AbortSignal} signal
 */
export async function getTripConversation(tripId, signal) {
  const page = await apiRequest(`/chat/conversations?tripId=${encodeURIComponent(tripId ?? NO_TRIP)}`, { signal })
  assertResponse(Array.isArray(page?.items))
  // 여행 조건을 모르는 옛 서버는 모든 대화를 준다. 그 안의 null은 삭제된 여행의 대화일 수도 있어 골라 쓰지 않는다.
  if (page.items.length !== 1) return null
  const [conversation] = page.items
  assertResponse(isText(conversation?.id))
  return String(conversation.tripId ?? NO_TRIP) === String(tripId ?? NO_TRIP) ? conversation : null
}

/**
 * 대화의 질문과 답 한 페이지(최신부터)
 * @param {string} id
 * @param {string | null} cursor
 * @param {AbortSignal} signal
 */
export async function listChatMessages(id, cursor, signal) {
  const page = await apiRequest(`${conversationPath(id)}/messages${pageQuery(cursor)}`, { signal })
  assertResponse(Array.isArray(page?.items))
  return { items: page.items.map(toMessage), nextCursor: page.nextCursor ?? null }
}

/**
 * @param {string} id
 * @param {AbortSignal} signal
 */
export function deleteChatConversation(id, signal) {
  return apiRequest(conversationPath(id), { method: 'DELETE', signal })
}
