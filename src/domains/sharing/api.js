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

/**
 * @typedef {'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED'} InvitationStatus
 *
 * @typedef {object} SentInvitation 만든 사람이 보낸 대기 중 초대
 * @property {string} id
 * @property {'USER' | 'LINK'} channel
 * @property {InvitationStatus} status
 * @property {{ nickname: string, loginIdMasked: string } | null} invitee 링크 초대면 null
 * @property {string} createdAt
 * @property {string} expiresAt
 *
 * @typedef {{ name: string, startDate: string, endDate: string }} InvitedTrip 초대받은 사람에게 보여 주는 여행 정보
 *
 * @typedef {object} ReceivedInvitation
 * @property {string} id
 * @property {InvitationStatus} status
 * @property {string} expiresAt
 * @property {InvitedTrip | null} trip 여행이 삭제됐으면 null(상태는 CANCELLED)
 * @property {{ nickname: string | null }} inviter 초대한 사람이 탈퇴했으면 닉네임이 null
 *
 * @typedef {'INVITABLE' | 'ALREADY_MEMBER' | 'ALREADY_INVITED' | 'SELF'} InviteeStatus
 * @typedef {{ tripId: string, alreadyMember: boolean, trip: import('@/domains/trip/api').TripDto }} JoinResult
 */

/** @param {string} tripId */
const sentPath = (tripId) => `/trips/${encodeURIComponent(tripId)}/invitations`
/** @param {string} invitationId */
const receivedPath = (invitationId) => `/invitations/${encodeURIComponent(invitationId)}`

/** 여행 공유를 쓸 수 있는지. 이 API가 없는 이전 서버는 404다. @param {AbortSignal} signal */
export function getSharingStatus(signal) {
  return apiRequest('/trip-sharing', { signal })
}

/**
 * 아이디가 정확히 같은 사람의 닉네임을 확인한다.
 * @param {string} tripId @param {string} loginId
 * @returns {Promise<{ loginId: string, nickname: string, status: InviteeStatus }>}
 */
export function lookupInvitee(tripId, loginId) {
  return apiRequest(`/trips/${encodeURIComponent(tripId)}/invitee-lookup`, { method: 'POST', body: { loginId } })
}

/** @param {string} tripId @param {string} loginId @param {string} key @param {AbortSignal} signal @returns {Promise<SentInvitation>} */
export function createInvitation(tripId, loginId, key, signal) {
  return apiRequest(sentPath(tripId), { method: 'POST', body: { loginId }, headers: { 'Idempotency-Key': key }, signal })
}

/** @param {any} response */
function itemsOf(response) {
  if (!Array.isArray(response?.items)) throw new Error('INVALID_API_RESPONSE')
  return response.items
}

/** 보낸 초대 중 대기 중인 것(만든 사람만). @param {string} tripId @returns {Promise<SentInvitation[]>} */
export async function listSentInvitations(tripId) {
  return itemsOf(await apiRequest(sentPath(tripId)))
}

/** 이미 취소했거나 만료됐으면 204다. @param {string} tripId @param {string} invitationId @returns {Promise<void>} */
export function cancelInvitation(tripId, invitationId) {
  return apiRequest(`${sentPath(tripId)}/${encodeURIComponent(invitationId)}`, { method: 'DELETE' })
}

/** 받은 초대 중 대기 중인 것. @returns {Promise<ReceivedInvitation[]>} */
export async function listReceivedInvitations() {
  return itemsOf(await apiRequest('/invitations/received'))
}

/** @param {string} invitationId @returns {Promise<ReceivedInvitation>} */
export function getInvitation(invitationId) {
  return apiRequest(receivedPath(invitationId))
}

/** @param {string} invitationId @param {string} key @param {AbortSignal} signal @returns {Promise<JoinResult>} */
export function acceptInvitation(invitationId, key, signal) {
  return apiRequest(`${receivedPath(invitationId)}/accept`, { method: 'POST', headers: { 'Idempotency-Key': key }, signal })
}

/** @param {string} invitationId @returns {Promise<void>} */
export function declineInvitation(invitationId) {
  return apiRequest(`${receivedPath(invitationId)}/decline`, { method: 'POST' })
}

/** 초대 링크를 만든다. `token`은 이 응답에만 있다. @param {string} tripId @param {string} key @param {AbortSignal} signal @returns {Promise<SentInvitation & { token: string }>} */
export function createInviteLink(tripId, key, signal) {
  return apiRequest(`/trips/${encodeURIComponent(tripId)}/invitation-links`, { method: 'POST', headers: { 'Idempotency-Key': key }, signal })
}

/**
 * 링크의 초대 내용. 로그인하지 않아도 되고, 대기 중이 아니면 `trip`과 `inviter`가 null이다.
 * @param {string} token
 * @returns {Promise<{ status: InvitationStatus, expiresAt: string, trip: InvitedTrip | null, inviter: { nickname: string } | null }>}
 */
export function previewInviteLink(token) {
  return apiRequest('/invitation-links/preview', { method: 'POST', body: { token }, authenticated: false })
}

/** @param {string} token @param {string} key @param {AbortSignal} signal @returns {Promise<JoinResult>} */
export function acceptInviteLink(token, key, signal) {
  return apiRequest('/invitation-links/accept', { method: 'POST', body: { token }, headers: { 'Idempotency-Key': key }, signal })
}
