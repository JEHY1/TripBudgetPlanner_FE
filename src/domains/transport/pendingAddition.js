/** 결과를 확인하지 못한 "예산에 더하기" 하나를 두는 키. 탭을 닫으면 사라지도록 sessionStorage에만 둔다. */
export const PENDING_ADDITION_KEY = 'enjoytrip:transport-addition:v1'

/**
 * 다시 보낼 때 키, 본문, 버전이 모두 처음과 같아야 두 번 더해지지 않는다.
 * @typedef {object} PendingAddition
 * @property {string} userId
 * @property {string} tripId
 * @property {string} key Idempotency-Key
 * @property {number} version 사용자가 확인한 예산의 버전(`If-Match`)
 * @property {import('@/domains/budget/api').TransportAdditionItem[]} items
 */

/**
 * 이 사용자가 남긴 것만 읽는다.
 * @param {string | undefined} userId
 * @returns {PendingAddition | null}
 */
export function readPendingAddition(userId) {
  try {
    const value = JSON.parse(sessionStorage.getItem(PENDING_ADDITION_KEY) ?? 'null')
    const valid =
      !!userId &&
      value?.userId === userId &&
      typeof value.tripId === 'string' &&
      typeof value.key === 'string' &&
      Number.isSafeInteger(value.version) &&
      Array.isArray(value.items)
    return valid ? value : null
  } catch {
    return null
  }
}

/** @param {PendingAddition} addition */
export function writePendingAddition(addition) {
  try {
    sessionStorage.setItem(PENDING_ADDITION_KEY, JSON.stringify(addition))
  } catch {
    // 저장소를 못 쓰면 새로고침 전까지만 이어진다.
  }
}

export function clearPendingAddition() {
  try {
    sessionStorage.removeItem(PENDING_ADDITION_KEY)
  } catch {
    // 저장소를 못 쓰는 환경이면 남은 것도 없다.
  }
}
