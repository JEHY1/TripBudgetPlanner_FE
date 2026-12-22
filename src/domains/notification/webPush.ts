import type { NotificationDto, NotificationType, PushSubscriptionCreateDto } from './api'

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

/**
 * 알림 권한이 바뀌었을 수 있을 때마다 `onChange`를 부른다(화면으로 돌아옴, 권한 `change`). 권한 창은 띄우지 않는다.
 * @returns 감시를 멈추는 함수
 */
export function watchNotificationPermission(onChange: () => void): () => void {
  let stopped = false
  let status: PermissionStatus | null = null
  const onVisible = () => {
    if (document.visibilityState === 'visible') onChange()
  }
  const hasDocument = typeof document !== 'undefined'
  if (hasDocument) document.addEventListener('visibilitychange', onVisible)
  // 권한 조회를 지원하지 않는 브라우저는 visibilitychange만 쓴다.
  navigator.permissions
    ?.query({ name: 'notifications' })
    .then((found) => {
      if (stopped) return
      status = found
      status.addEventListener('change', onChange)
    })
    .catch(() => undefined)
  return () => {
    stopped = true
    if (hasDocument) document.removeEventListener('visibilitychange', onVisible)
    status?.removeEventListener('change', onChange)
  }
}

const PERMISSION_POLL_MS = 500
const PERMISSION_POLL_LIMIT_MS = 120_000

/**
 * 알림 권한을 요청하고 답을 기다린다. **사용자 클릭 안에서** 첫 비동기 작업으로 불러야 한다.
 * 삼성 인터넷에서 허용해도 Promise가 끝나지 않고 옛 콜백만 불린다는 보고가 있어 콜백도 받고,
 * 둘 다 오지 않아도 권한 값이 `granted`로 바뀌면 허용으로 본다. 아무 답이 없으면 끝나지 않으므로
 * 기다리는 시간은 호출하는 쪽에서 정한다.
 */
export function requestNotificationPermission(): Promise<NotificationPermission> {
  return new Promise((resolve) => {
    let stopWatching: () => void = () => undefined
    let poll: ReturnType<typeof setInterval> | undefined
    let settled = false
    const settle = (answer: NotificationPermission) => {
      if (settled) return
      settled = true
      clearInterval(poll)
      stopWatching()
      // 명세대로면 콜백·Promise가 내부 값 `prompt`를 그대로 줄 수도 있다.
      resolve(answer === 'granted' || answer === 'denied' ? answer : 'default')
    }
    const check = () => {
      if (currentPermission() === 'granted') settle('granted')
    }
    const fail = () => settle(currentPermission())
    try {
      // 아주 오래된 브라우저는 Promise 없이 콜백만 부른다.
      const request = Notification.requestPermission(settle) as Promise<NotificationPermission> | undefined
      request?.then(settle, fail)
    } catch {
      fail()
    }
    if (settled) return
    stopWatching = watchNotificationPermission(check)
    poll = setInterval(check, PERMISSION_POLL_MS)
    setTimeout(() => clearInterval(poll), PERMISSION_POLL_LIMIT_MS)
  })
}

/**
 * 활성화된 서비스 워커 등록을 돌려준다(`subscribe()`는 활성 워커가 없으면 실패한다).
 * 없으면 등록하고 활성화를 기다린다. 설치가 실패하면 던지고, 끝나지 않을 수 있어 호출하는 쪽에서 시간을 잰다.
 */
export async function getActiveServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
  const container = navigator.serviceWorker
  let registration = await container.getRegistration()
  if (registration?.active) return registration
  if (!registration?.installing && !registration?.waiting) registration = await container.register(SERVICE_WORKER_URL)
  if (registration.active) return registration

  const pending = registration
  const worker = pending.installing ?? pending.waiting
  return new Promise((resolve, reject) => {
    // `ready`는 설치가 실패해도 거절되지 않고 계속 기다린다.
    const onStateChange = () => {
      if (worker?.state === 'redundant' && !pending.active && !pending.waiting && !pending.installing) {
        reject(new Error('SERVICE_WORKER_INSTALL_FAILED'))
      }
    }
    worker?.addEventListener('statechange', onStateChange)
    void container.ready.then((ready) => {
      worker?.removeEventListener('statechange', onStateChange)
      resolve(ready)
    })
  })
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
  // 초대는 번호가 있어야 열 수 있다(`invitationPath`). 번호가 없으면 받은 초대가 있는 알림함을 연다.
  TRIP_INVITATION: '/notifications',
  TRIP_OWNERSHIP_TRANSFERRED: '/',
}

/** 초대 알림이 여는 초대 화면. 번호가 없거나 모양이 다르면 null */
export function invitationPath(notification: Pick<NotificationDto, 'payload'>): string | null {
  const id = notification.payload?.invitationId
  return typeof id === 'string' && /^[0-9]+$/.test(id) ? `/invitations/${id}` : null
}

/** 알림 종류의 이동 화면. 모르는 종류면 홈 */
export function notificationTargetPath(type: string): string {
  return NOTIFICATION_TARGET_PATH[type as NotificationType] ?? '/'
}
