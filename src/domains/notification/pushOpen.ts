import type { LocationQuery } from 'vue-router'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useNotificationStore } from './stores/notificationStore'
import { getNotification } from './api'
import { invitationPath, notificationTargetPath } from './webPush'

function queryValue(query: LocationQuery, key: string): string | null {
  const value = query[key]
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' && /^[0-9]+$/.test(first) ? first : null
}

/**
 * 푸시 알림 클릭으로 들어온 `/push-open?notificationId&type&tripId&invitationId`를 실제 화면 경로로 바꾼다.
 * 알림을 읽음 처리하고(실패 무시), 알림의 여행을 현재 여행으로 고른 뒤 종류별 화면(리포트·예산)으로 보낸다.
 * 초대는 아직 내 여행이 아니므로 초대 화면을 연다. 주소에 초대 번호가 없으면(이전 서버) 알림을 다시 읽어 찾는다.
 * 여행을 찾지 못하거나 불러오지 못하면 알림함으로 보낸다. 상세는 로그인한 API로 다시 읽는다.
 */
export async function resolvePushOpenTarget(query: LocationQuery, userId: string): Promise<string> {
  const notificationId = queryValue(query, 'notificationId')
  const tripId = queryValue(query, 'tripId')
  const type = typeof query.type === 'string' ? query.type : ''

  if (notificationId) void useNotificationStore().markRead(notificationId).catch(() => undefined)
  if (type === 'TRIP_INVITATION') {
    const direct = invitationPath({ payload: { invitationId: query.invitationId } })
    if (direct) return direct
    if (!notificationId) return '/notifications'
    return getNotification(notificationId).then((item) => invitationPath(item) ?? '/notifications', () => '/notifications')
  }
  if (!tripId) return '/notifications'

  const trips = useTripStore()
  try {
    await trips.initialize(userId)
    // 앱을 켜 둔 사이 참여했거나 넘겨받은 여행이면 목록과 역할이 낡았다.
    if (type === 'TRIP_OWNERSHIP_TRANSFERRED' || !trips.trips.some((trip) => trip.id === tripId)) await trips.refreshTripList()
    if (!trips.trips.some((trip) => trip.id === tripId)) return '/notifications'
    if (trips.currentId !== tripId) await trips.selectTrip(tripId)
  } catch {
    return '/notifications'
  }
  return notificationTargetPath(type)
}
