import { apiRequest, limitRequest } from '@/shared/api/client'

/**
 * 답 하나를 기다리는 시간. 서버는 최대 60초쯤 걸리고 그 앞에 토큰 갱신이 끼어들 수 있어
 * 계약의 최소 75초보다 길게 둔다. 이 요청에만 쓴다.
 */
export const CHAT_ANSWER_LIMIT_MS = 90_000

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
 * 지난 대화 한 페이지(최근 대화부터)
 * @param {string | null} cursor
 * @param {AbortSignal} signal
 */
export async function listChatConversations(cursor, signal) {
  const page = await apiRequest(`/chat/conversations${pageQuery(cursor)}`, { signal })
  assertResponse(Array.isArray(page?.items))
  return { items: page.items, nextCursor: page.nextCursor ?? null }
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

/** @param {AbortSignal} signal */
export function deleteAllChatConversations(signal) {
  return apiRequest('/chat/conversations', { method: 'DELETE', signal })
}
