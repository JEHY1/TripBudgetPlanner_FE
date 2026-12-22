/* EnjoyTrip 서비스 워커: 웹 푸시 표시·클릭 이동·구독 변경 알림만 맡는다(오프라인 캐시 없음).
 * 메시지 종류 문자열은 src/domains/notification/webPush.ts와 같아야 한다. */

const MESSAGE_NAVIGATE = 'enjoytrip:navigate'
const MESSAGE_SUBSCRIPTION_CHANGE = 'enjoytrip:push-subscription-change'
const DEFAULT_TITLE = 'EnjoyTrip'
const ICON = '/icons/icon-192.png'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

/**
 * 계약 `WebPushMessage`를 읽는다. JSON이 아니거나 비어 있으면 null.
 * @param {PushMessageData | null} data
 */
function readMessage(data) {
  if (!data) return null
  try {
    const message = data.json()
    return message && typeof message === 'object' ? message : null
  } catch {
    return null
  }
}

/**
 * 알림 클릭 때 열 앱 주소. 앱의 `/push-open` 경로가 여행을 고르고 종류별 화면(리포트·예산)으로 보낸다.
 * 초대는 아직 내 여행이 아니라 `invitationId`로 초대 화면을 연다(이전 서버는 보내지 않는다).
 * @param {{ notificationId?: string, type?: string, tripId?: string | null, invitationId?: string } | undefined} data
 */
function targetUrl(data) {
  const params = new URLSearchParams()
  if (data && data.notificationId) params.set('notificationId', String(data.notificationId))
  if (data && data.type) params.set('type', String(data.type))
  if (data && data.tripId) params.set('tripId', String(data.tripId))
  if (data && data.invitationId) params.set('invitationId', String(data.invitationId))
  const query = params.toString()
  return query ? `/push-open?${query}` : '/notifications'
}

self.addEventListener('push', (event) => {
  const message = readMessage(event.data)
  const title = (message && message.title) || DEFAULT_TITLE
  const options = {
    body: (message && message.body) || '',
    icon: ICON,
    badge: ICON,
    data: message || {},
  }
  // at-least-once 전달이라 같은 알림은 tag로 합친다.
  if (message && message.notificationId) options.tag = String(message.notificationId)
  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = targetUrl(event.notification.data)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const client = windows.find((item) => new URL(item.url).origin === self.location.origin)
      if (client) {
        await client.focus()
        client.postMessage({ type: MESSAGE_NAVIGATE, url })
        return
      }
      await self.clients.openWindow(url)
    })(),
  )
})

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      // 브라우저가 새 구독을 주지 않았으면 이전 옵션(같은 VAPID 키)으로 다시 구독해 둔다.
      if (!event.newSubscription && event.oldSubscription && event.oldSubscription.options) {
        try {
          await self.registration.pushManager.subscribe(event.oldSubscription.options)
        } catch {
          // 다음 앱 시작 때 앱이 다시 구독한다.
        }
      }
      // 서버 등록(PUT)은 로그인 토큰을 가진 앱 창이 한다. 열린 창이 없으면 다음 앱 시작 때 등록된다.
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) client.postMessage({ type: MESSAGE_SUBSCRIPTION_CHANGE })
    })(),
  )
})
