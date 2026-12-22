import { apiRequest } from '@/shared/api/client'

/**
 * @typedef {object} TripMember
 * @property {string} userId
 * @property {string} nickname
 * @property {string} loginIdMasked
 * @property {import('@/domains/trip/api').TripRole} role
 * @property {string} joinedAt
 * @property {boolean} me
 *
 * @typedef {object} TripMembers
 * @property {TripMember[]} items 만든 사람, 그다음 참여한 순서
 * @property {number} maxMembers 만든 사람을 포함한 최대 인원
 * @property {number | null} pendingInvitationCount 만든 사람에게만 숫자
 */

/** @param {string} tripId */
const membersPath = (tripId) => `/trips/${encodeURIComponent(tripId)}/members`

/**
 * @param {string} tripId
 * @returns {Promise<TripMembers>}
 */
export async function listMembers(tripId) {
  const response = await apiRequest(membersPath(tripId))
  if (!Array.isArray(response?.items)) throw new Error('INVALID_API_RESPONSE')
  return response
}

/** 내보내기(만든 사람만). 이미 나간 사람이면 404. @param {string} tripId @param {string} userId @returns {Promise<void>} */
export function removeMember(tripId, userId) {
  return apiRequest(`${membersPath(tripId)}/${encodeURIComponent(userId)}`, { method: 'DELETE' })
}

/** 나가기(멤버 본인). 이미 나왔으면 404. @param {string} tripId @returns {Promise<void>} */
export function leaveTrip(tripId) {
  return apiRequest(`${membersPath(tripId)}/me`, { method: 'DELETE' })
}
