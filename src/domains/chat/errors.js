import { ApiError } from '@/shared/api/client'

/**
 * 질문 전송이 실패했을 때 서버에서 질문이 어떻게 됐는지.
 * - `running`: 같은 질문을 아직 처리 중. `Retry-After` 뒤 같은 키로 다시 보낸다
 * - `unknown`: 처리됐는지 알 수 없음. 같은 키와 같은 본문으로 다시 보낸다
 * - `rejected`: AI를 부르기 전에 거절됨. 앞선 전송의 결과를 모르면 같은 키를, 아니면 새 키를 쓴다
 * - `finished`: 이 키로는 더 할 일이 없음. 다시 물으려면 새 키가 필요하다
 * @typedef {'running' | 'unknown' | 'rejected' | 'finished'} QuestionOutcome
 */

/** @type {Record<string, QuestionOutcome>} */
const OUTCOMES = {
  IDEMPOTENCY_IN_PROGRESS: 'running',
  CHAT_IN_PROGRESS: 'rejected',
  CHAT_BUSY: 'rejected',
  CHAT_UNAVAILABLE: 'rejected',
  CHAT_DAILY_LIMIT_EXCEEDED: 'rejected',
  CHAT_SERVICE_LIMIT_EXCEEDED: 'rejected',
  CHAT_AI_ERROR: 'finished',
  CHAT_TIMEOUT: 'finished',
}

/**
 * 계약의 오류 코드로 다음 전송 방법을 정한다.
 * 코드 없는 5xx는 중간 장비가 준 답이라 백엔드가 처리했는지 알 수 없다.
 * @param {unknown} error
 * @returns {QuestionOutcome}
 */
export function questionOutcome(error) {
  // 응답 본문을 읽다 끊긴 경우도 여기로 온다.
  if (!(error instanceof ApiError) || error.status === 0) return 'unknown'
  if (error.code in OUTCOMES) return OUTCOMES[error.code]
  if (error.code.startsWith('HTTP_') && error.status >= 500) return 'unknown'
  if (error.status === 502 || error.status === 504) return 'finished'
  if (error.status >= 500) return 'unknown'
  return error.status === 429 ? 'rejected' : 'finished'
}

/**
 * 404가 무엇이 없다는 뜻인지. 서버가 알려 주지 않으면 `unknown`, 404가 아니면 null.
 * @param {unknown} error
 * @returns {'conversation' | 'trip' | 'unknown' | null}
 */
export function missingTarget(error) {
  if (!(error instanceof ApiError) || error.status !== 404) return null
  const fields = error.fieldErrors()
  if ('conversationId' in fields) return 'conversation'
  return 'tripId' in fields ? 'trip' : 'unknown'
}

/**
 * 질문한 여행과 대화의 여행이 달라 거절됐는지. 화면이 들고 있던 대화가 낡았다는 뜻이다.
 * @param {unknown} error
 */
export const isTripMismatch = (error) => error instanceof ApiError && error.code === 'CHAT_TRIP_MISMATCH'

/** @type {Record<string, string>} */
const QUESTION_ERROR_TEXT = {
  NETWORK_ERROR: '연결이 끊겨 답을 받지 못했어요. 다시 시도하면 같은 질문의 답을 이어서 확인해요.',
  TIMEOUT: '답이 오래 걸려 기다리기를 멈췄어요. 다시 시도하면 같은 질문의 답을 이어서 확인해요.',
  IDEMPOTENCY_IN_PROGRESS: '아직 이 질문에 답하고 있어요. 잠시 뒤 다시 확인해 주세요.',
  CHAT_IN_PROGRESS: '먼저 보낸 다른 질문에 답하고 있어요. 그 답이 끝난 뒤 다시 시도해 주세요.',
  CHAT_BUSY: '지금 질문이 많이 몰렸어요. 잠시 뒤 다시 시도해 주세요.',
  CHAT_UNAVAILABLE: '지금은 여행 도우미를 쓸 수 없어요. 나중에 다시 찾아 주세요.',
  CHAT_DAILY_LIMIT_EXCEEDED: '오늘 물어볼 수 있는 횟수를 모두 썼어요. 내일 다시 물어봐 주세요.',
  CHAT_SERVICE_LIMIT_EXCEEDED: '오늘은 여행 도우미 이용이 모두 끝났어요. 내일 다시 물어봐 주세요.',
  CHAT_TRIP_MISMATCH: '이 여행의 대화가 바뀌어 질문을 보내지 못했어요. 대화를 확인한 뒤 다시 시도해 주세요.',
  CHAT_AI_ERROR: 'AI가 답을 만들지 못했어요. 다시 물어봐 주세요.',
  CHAT_TIMEOUT: 'AI가 제시간에 답을 만들지 못했어요. 질문을 짧게 나눠 다시 물어봐 주세요.',
  RESOURCE_NOT_FOUND: '이 대화나 고른 여행이 지워진 것 같아요. 다시 시도해 주세요.',
}

/**
 * 질문 실패 안내. 내부 코드는 보여 주지 않고, 모르는 오류는 일반 문구로 안내한다.
 * @param {unknown} error
 * @returns {string}
 */
export function questionErrorText(error) {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION_ERROR') {
      const code = error.fieldErrors().message
      if (code === 'SIZE') return '질문이 너무 길어요. 짧게 고쳐서 다시 물어봐 주세요.'
      if (code === 'NOT_BLANK') return '질문을 입력해 주세요.'
    }
    if (missingTarget(error) === 'conversation') {
      return '묻던 대화가 지워졌거나 바뀌어서 답이 남지 않았어요. 다시 시도하면 지금 대화에 이어서 물어요.'
    }
    if (error.code in QUESTION_ERROR_TEXT) return QUESTION_ERROR_TEXT[error.code]
  }
  return '답을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.'
}

/**
 * 불러오기·삭제 실패 안내
 * @param {unknown} error
 * @param {string} fallback
 * @returns {string}
 */
export function chatLoadErrorText(error, fallback) {
  if (error instanceof ApiError && error.status === 0) return `${fallback} 인터넷 연결을 확인해 주세요.`
  return `${fallback} 잠시 뒤 다시 시도해 주세요.`
}
