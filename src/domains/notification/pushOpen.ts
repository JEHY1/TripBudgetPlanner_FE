import type { LocationQuery } from 'vue-router'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useNotificationStore } from './stores/notificationStore'
import { notificationTargetPath } from './webPush'

function queryValue(query: LocationQuery, key: string): string | null {
  const value = query[key]
  const first = Array.isArray(value) ? value[0] : value
  return typeof first === 'string' && /^[0-9]+$/.test(first) ? first : null
}

/**
 * 푸시 알림 클릭으로 들어온 `/push-open?notificationId&type&tripId`를 실제 화면 경로로 바꾼다.
 * 알림을 읽음 처리하고(실패 무시), 알림의 여행을 현재 여행으로 고른 뒤 종류별 화면(리포트·예산)으로 보낸다.
 * 여행을 찾지 못하거나 불러오지 못하면 알림함으로 보낸다. 상세는 로그인한 API로 다시 읽는다.
 */
export async function resolvePushOpenTarget(query: LocationQuery, userId: string): Promise<string> {
  const notificationId = queryValue(query, 'notificationId')
  const tripId = queryValue(query, 'tripId')
  const type = typeof query.type === 'string' ? query.type : ''

  if (notificationId) void useNotificationStore().markRead(notificationId).catch(() => undefined)
  if (!tripId) return '/notifications'

  const trips = useTripStore()
  try {
    await trips.initialize(userId)
    if (!trips.trips.some((trip) => trip.id === tripId)) return '/notifications'
    if (trips.currentId !== tripId) await trips.selectTrip(tripId)
  } catch {
    return '/notifications'
  }
  return notificationTargetPath(type)
}
