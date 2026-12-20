/** 끝나지 않은 질문 하나를 두는 키. 탭을 닫으면 사라지도록 sessionStorage에만 둔다. */
export const PENDING_QUESTION_KEY = 'enjoytrip:chat-pending:v1'

/**
 * @typedef {{ conversationId: string | null, tripId: string | null, message: string }} QuestionBody
 * @typedef {{ userId: string, key: string, body: QuestionBody, sentAt: number }} StoredQuestion
 */

/**
 * 이 사용자가 남긴 질문만 읽는다.
 * @param {string} userId
 * @returns {StoredQuestion | null}
 */
export function readPendingQuestion(userId) {
  try {
    const value = JSON.parse(sessionStorage.getItem(PENDING_QUESTION_KEY) ?? 'null')
    const valid = value?.userId === userId && typeof value.key === 'string' && typeof value.body?.message === 'string'
    return valid ? value : null
  } catch {
    return null
  }
}

/** @param {StoredQuestion} question */
export function writePendingQuestion(question) {
  try {
    sessionStorage.setItem(PENDING_QUESTION_KEY, JSON.stringify(question))
  } catch {
    // 저장소를 못 쓰면 새로고침 전까지만 이어진다.
  }
}

export function clearPendingQuestion() {
  try {
    sessionStorage.removeItem(PENDING_QUESTION_KEY)
  } catch {
    // 저장소를 못 쓰는 환경이면 남은 것도 없다.
  }
}

/**
 * 다른 사용자가 남긴 질문을 지운다.
 * @param {string} userId
 */
export function keepPendingQuestionOnlyFor(userId) {
  if (!readPendingQuestion(userId)) clearPendingQuestion()
}
