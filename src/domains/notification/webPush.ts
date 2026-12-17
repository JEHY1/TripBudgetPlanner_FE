import type { NotificationType, PushSubscriptionCreateDto } from './api'

/** 서비스 워커 파일 경로(`public/sw.js`). 범위는 앱 전체(`/`) */
export const SERVICE_WORKER_URL = '/sw.js'

/** 서비스 워커 ↔ 앱 메시지 종류. `public/sw.js`와 같은 값을 쓴다. */
export const SW_MESSAGE_NAVIGATE = 'enjoytrip:navigate'
export const SW_MESSAGE_SUBSCRIPTION_CHANGE = 'enjoytrip:push-subscription-change'

/**
 * 이 브라우저에서 웹 푸시를 쓸 수 있는지.
 * - `supported`: 서비스 워커·Push API·Notification이 모두 있다.
 * - `ios-install-required`: iOS/iPadOS Safari 탭이라 홈 화면에 추가해야 한다(16.4 이상).
 * - `unsupported`: 그 밖에 Push API가 없는 브라우저(iOS 16.4 미만 포함).
 */
export type WebPushSupport = 'supported' | 'ios-install-required' | 'unsupported'

/** iOS/iPadOS 기기인지(iPadOS는 데스크톱 UA라 터치 지원으로 판별). */
export function isIosDevice(nav: Pick<Navigator, 'userAgent' | 'platform' | 'maxTouchPoints'> = navigator): boolean {
  if (/iPhone|iPad|iPod/i.test(nav.userAgent)) return true
  return nav.platform === 'MacIntel' && nav.maxTouchPoints > 1
}

/** 홈 화면에 추가한 웹 앱(standalone)으로 실행 중인지. */
export function isStandaloneDisplay(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  const mediaStandalone =
    typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches
  return iosStandalone || mediaStandalone
}

/** 현재 브라우저의 웹 푸시 지원 상태를 판별한다. */
export function detectWebPushSupport(): WebPushSupport {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'unsupported'
  const hasApis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (isIosDevice() && !isStandaloneDisplay()) return 'ios-install-required'
  return hasApis ? 'supported' : 'unsupported'
}

/** 현재 알림 권한. Notification API가 없으면 `denied`로 본다. */
export function currentPermission(): NotificationPermission {
  return typeof Notification === 'undefined' ? 'denied' : Notification.permission
}

/** base64url(패딩 없음) VAPID 공개키를 `applicationServerKey`용 바이트로 바꾼다. */
export function base64UrlToUint8Array(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** `PushSubscription.toJSON()`을 계약 `PushSubscriptionCreate` 모양으로 확인해 꺼낸다. */
export function subscriptionToDto(subscription: PushSubscription): PushSubscriptionCreateDto {
  const json = subscription.toJSON()
  const p256dh = json.keys?.p256dh
  const auth = json.keys?.auth
  if (!json.endpoint || !p256dh || !auth) throw new Error('PUSH_SUBSCRIPTION_INCOMPLETE')
  return { endpoint: json.endpoint, expirationTime: json.expirationTime ?? null, keys: { p256dh, auth } }
}

/** 등록된 서비스 워커를 기다린다(앱 시작 때 `registerServiceWorker`로 등록). */
export async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration()
  if (existing) return existing
  await navigator.serviceWorker.register(SERVICE_WORKER_URL)
  return navigator.serviceWorker.ready
}

/** 이 브라우저의 현재 구독(없으면 null). 지원하지 않으면 null */
export async function getCurrentSubscription(): Promise<PushSubscription | null> {
  if (detectWebPushSupport() !== 'supported') return null
  const registration = await navigator.serviceWorker.getRegistration()
  return registration ? registration.pushManager.getSubscription() : null
}

/**
 * 앱 시작 때 서비스 워커를 등록한다. 지원하지 않는 브라우저에서는 아무것도 하지 않고,
 * 실패해도 앱 사용을 막지 않는다.
 */
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return Promise.resolve(null)
  return navigator.serviceWorker.register(SERVICE_WORKER_URL).catch(() => null)
}

/** 알림 종류별 이동 화면. 알림함과 푸시 알림 클릭이 같은 규칙을 쓴다. */
export const NOTIFICATION_TARGET_PATH: Record<NotificationType, string> = {
  DAILY_REPORT: '/report',
  BUDGET_80_PERCENT: '/budget',
  BUDGET_EXCEEDED: '/budget',
  DAILY_TARGET_EXCEEDED: '/report',
}

/** 알림 종류의 이동 화면. 모르는 종류면 홈 */
export function notificationTargetPath(type: string): string {
  return NOTIFICATION_TARGET_PATH[type as NotificationType] ?? '/'
}
