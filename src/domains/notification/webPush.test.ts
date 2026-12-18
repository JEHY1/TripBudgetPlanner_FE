import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { setAccessToken } from '@/shared/api/client'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { updateNotificationPreferences, type NotificationPreferencesDto } from './api'
import { PUSH_SUBSCRIPTION_ID_KEY, useWebPushStore } from './stores/webPushStore'
import { base64UrlToUint8Array, detectWebPushSupport, notificationTargetPath } from './webPush'

const VAPID_KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
const PREFERENCES: NotificationPreferencesDto = {
  dailyReportInAppEnabled: true,
  budget80Enabled: true,
  budgetExceededEnabled: false,
  dailyTargetExceededEnabled: true,
  webPushEnabled: false,
  timeZone: 'Asia/Seoul',
}

interface Call {
  method: string
  path: string
  body: unknown
}

type Route = (call: Call) => Response | undefined

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ status, code, title: code }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  })

let calls: Call[] = []

/** fetch를 경로·메서드 기준으로 흉내 낸다. 처리하지 못한 요청은 500 */
function mockFetch(route: Route) {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const path = new URL(url, 'http://localhost').pathname.replace(/^\/api\/v1/, '')
      const call = { method: init.method ?? 'GET', path, body: init.body ? JSON.parse(String(init.body)) : undefined }
      calls.push(call)
      return route(call) ?? problem(500, 'UNEXPECTED')
    }),
  )
}

function fakeSubscription(endpoint = 'https://fcm.googleapis.com/fcm/send/abc') {
  return {
    endpoint,
    options: { applicationServerKey: base64UrlToUint8Array(VAPID_KEY).buffer, userVisibleOnly: true },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }),
    unsubscribe: vi.fn(async () => {
      calls.push({ method: 'UNSUBSCRIBE', path: endpoint, body: undefined })
      return true
    }),
  }
}

/** 브라우저 전역(window·navigator·Notification·localStorage)을 웹 푸시 지원 환경으로 꾸민다. */
function mockBrowser(options: { permission?: NotificationPermission; requestResult?: NotificationPermission; subscription?: ReturnType<typeof fakeSubscription> | null } = {}) {
  let subscription = options.subscription ?? null
  const pushManager = {
    getSubscription: vi.fn(async () => subscription),
    subscribe: vi.fn(async () => {
      subscription = fakeSubscription()
      return subscription
    }),
  }
  const registration = { pushManager }
  const storage = new Map<string, string>()
  const notification = {
    permission: options.permission ?? 'default',
    requestPermission: vi.fn(async () => options.requestResult ?? 'granted'),
  }
  vi.stubGlobal('window', { PushManager: function PushManager() {}, Notification: notification, matchMedia: () => ({ matches: false }) })
  vi.stubGlobal('Notification', notification)
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130',
    platform: 'Win32',
    maxTouchPoints: 0,
    serviceWorker: {
      getRegistration: vi.fn(async () => registration),
      register: vi.fn(async () => registration),
      ready: Promise.resolve(registration),
    },
  })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  return { pushManager, notification, storage, current: () => subscription }
}

beforeEach(() => {
  setActivePinia(createPinia())
  setAccessToken('access-token')
})

afterEach(() => {
  setAccessToken(null)
  vi.unstubAllGlobals()
})

describe('알림 설정 PUT 본문', () => {
  it('webPushEnabled를 항상 넣고 timeZone은 보내지 않는다', async () => {
    mockFetch((call) => (call.method === 'PUT' ? json(200, { ...PREFERENCES, ...(call.body as object) }) : undefined))

    await updateNotificationPreferences({ ...PREFERENCES, webPushEnabled: false })
    await updateNotificationPreferences({ ...PREFERENCES, webPushEnabled: true })

    expect(calls.map((call) => call.body)).toEqual([
      { dailyReportInAppEnabled: true, budget80Enabled: true, budgetExceededEnabled: false, dailyTargetExceededEnabled: true, webPushEnabled: false },
      { dailyReportInAppEnabled: true, budget80Enabled: true, budgetExceededEnabled: false, dailyTargetExceededEnabled: true, webPushEnabled: true },
    ])
    expect(calls.every((call) => call.path === '/users/me/notification-preferences')).toBe(true)
  })
})

describe('웹 푸시 켜기', () => {
  it('권한 → VAPID 키 → subscribe → 구독 PUT → webPushEnabled true 저장 순서로 진행하고 id를 보관한다', async () => {
    const browser = mockBrowser()
    mockFetch((call) => {
      if (call.path === '/push/vapid-public-key') return json(200, { publicKey: VAPID_KEY })
      if (call.path === '/users/me/push-subscriptions') return json(201, { id: '77', createdAt: '2026-12-18T00:00:00Z', expirationTime: null })
      if (call.path === '/users/me/notification-preferences' && call.method === 'GET') return json(200, PREFERENCES)
      if (call.path === '/users/me/notification-preferences') return json(200, { ...PREFERENCES, ...(call.body as object) })
      return undefined
    })
    const store = useWebPushStore()

    await expect(store.enable()).resolves.toBe('enabled')

    expect(browser.notification.requestPermission).toHaveBeenCalledTimes(1)
    expect(browser.pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(VAPID_KEY),
    })
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /push/vapid-public-key',
      'PUT /users/me/push-subscriptions',
      'GET /users/me/notification-preferences',
      'PUT /users/me/notification-preferences',
    ])
    expect(calls[1].body).toEqual({
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
      expirationTime: null,
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    })
    expect(calls[3].body).toMatchObject({ webPushEnabled: true, budgetExceededEnabled: false })
    expect(store.subscriptionId).toBe('77')
    expect(browser.storage.get(PUSH_SUBSCRIPTION_ID_KEY)).toBe('77')
  })

  it('503 WEB_PUSH_UNAVAILABLE이면 구독·설정 저장 없이 unavailable을 돌려준다', async () => {
    const browser = mockBrowser()
    mockFetch((call) => (call.path === '/push/vapid-public-key' ? problem(503, 'WEB_PUSH_UNAVAILABLE') : undefined))
    const store = useWebPushStore()

    await expect(store.enable()).resolves.toBe('unavailable')

    expect(store.unavailable).toBe(true)
    expect(browser.pushManager.subscribe).not.toHaveBeenCalled()
    expect(calls.map((call) => call.path)).toEqual(['/push/vapid-public-key'])
  })

  it('권한을 거부하면 서버를 부르지 않고 denied를 돌려준다', async () => {
    const browser = mockBrowser({ requestResult: 'denied' })
    mockFetch(() => undefined)
    const store = useWebPushStore()

    await expect(store.enable()).resolves.toBe('denied')

    expect(store.permission).toBe('denied')
    expect(browser.pushManager.subscribe).not.toHaveBeenCalled()
    expect(calls).toHaveLength(0)
  })

  it('Push API가 없는 브라우저는 unsupported, iOS Safari 탭은 홈 화면 추가 안내 대상이다', async () => {
    vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux) Firefox/50', platform: 'Linux', maxTouchPoints: 0 })
    expect(detectWebPushSupport()).toBe('unsupported')
    mockFetch(() => undefined)
    await expect(useWebPushStore().enable()).resolves.toBe('unsupported')
    expect(calls).toHaveLength(0)

    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
      serviceWorker: {},
    })
    expect(detectWebPushSupport()).toBe('ios-install-required')
  })
})

describe('웹 푸시 끄기·로그아웃', () => {
  it('토글을 끄면 D22 순서(unsubscribe → DELETE → webPushEnabled false 저장)로 호출한다', async () => {
    const subscription = fakeSubscription()
    const browser = mockBrowser({ permission: 'granted', subscription })
    browser.storage.set(PUSH_SUBSCRIPTION_ID_KEY, '77')
    mockFetch((call) => {
      if (call.path === '/users/me/notification-preferences' && call.method === 'GET') return json(200, { ...PREFERENCES, webPushEnabled: true })
      if (call.path === '/users/me/notification-preferences') return json(200, { ...PREFERENCES, ...(call.body as object) })
      if (call.method === 'DELETE') return new Response(null, { status: 204 })
      return undefined
    })
    const store = useWebPushStore()

    await store.disable()

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'UNSUBSCRIBE https://fcm.googleapis.com/fcm/send/abc',
      'DELETE /users/me/push-subscriptions/77',
      'GET /users/me/notification-preferences',
      'PUT /users/me/notification-preferences',
    ])
    expect(calls[3].body).toEqual({
      dailyReportInAppEnabled: true,
      budget80Enabled: true,
      budgetExceededEnabled: false,
      dailyTargetExceededEnabled: true,
      webPushEnabled: false,
    })
    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1)
    expect(store.subscriptionId).toBeNull()
    expect(browser.storage.has(PUSH_SUBSCRIPTION_ID_KEY)).toBe(false)
  })

  it('토글을 끌 때 DELETE가 404면 이미 해제된 것으로 보고 설정 저장까지 계속한다', async () => {
    const subscription = fakeSubscription()
    const browser = mockBrowser({ permission: 'granted', subscription })
    browser.storage.set(PUSH_SUBSCRIPTION_ID_KEY, '77')
    mockFetch((call) => {
      if (call.path === '/users/me/notification-preferences' && call.method === 'GET') return json(200, { ...PREFERENCES, webPushEnabled: true })
      if (call.path === '/users/me/notification-preferences') return json(200, { ...PREFERENCES, ...(call.body as object) })
      if (call.method === 'DELETE') return problem(404, 'RESOURCE_NOT_FOUND')
      return undefined
    })
    const store = useWebPushStore()

    await expect(store.disable()).resolves.toBeUndefined()

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'UNSUBSCRIBE https://fcm.googleapis.com/fcm/send/abc',
      'DELETE /users/me/push-subscriptions/77',
      'GET /users/me/notification-preferences',
      'PUT /users/me/notification-preferences',
    ])
    expect(calls[3].body).toMatchObject({ webPushEnabled: false })
    expect(store.subscriptionId).toBeNull()
  })

  it('로그아웃 때 unsubscribe → DELETE 후 로그아웃 요청만 보내고 webPushEnabled는 바꾸지 않는다', async () => {
    const subscription = fakeSubscription()
    const browser = mockBrowser({ permission: 'granted', subscription })
    browser.storage.set(PUSH_SUBSCRIPTION_ID_KEY, '77')
    mockFetch((call) => {
      if (call.method === 'DELETE') return new Response(null, { status: 204 })
      if (call.path === '/auth/logout') return new Response(null, { status: 204 })
      return undefined
    })
    const auth = useAuthStore()
    auth.user = { id: 'user-a', loginId: 'a', nickname: 'A' }

    await auth.logout()

    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1)
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'UNSUBSCRIBE https://fcm.googleapis.com/fcm/send/abc',
      'DELETE /users/me/push-subscriptions/77',
      'POST /auth/logout',
    ])
    expect(calls.some((call) => call.path === '/users/me/notification-preferences')).toBe(false)
    expect(browser.storage.has(PUSH_SUBSCRIPTION_ID_KEY)).toBe(false)
    expect(auth.user).toBeNull()
  })

  it('구독 해제가 실패해도(404·500) 로그아웃은 계속한다', async () => {
    const subscription = fakeSubscription()
    subscription.unsubscribe.mockRejectedValueOnce(new Error('boom'))
    const browser = mockBrowser({ permission: 'granted', subscription })
    browser.storage.set(PUSH_SUBSCRIPTION_ID_KEY, '77')
    mockFetch((call) => (call.path === '/auth/logout' ? new Response(null, { status: 204 }) : undefined))
    const auth = useAuthStore()
    auth.user = { id: 'user-a', loginId: 'a', nickname: 'A' }

    await auth.logout()

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'DELETE /users/me/push-subscriptions/77',
      'POST /auth/logout',
    ])
    expect(calls.some((call) => call.path === '/users/me/notification-preferences')).toBe(false)
    expect(auth.user).toBeNull()
  })

  it('보관한 id가 없으면 같은 구독을 PUT해 id를 얻은 뒤 DELETE한다', async () => {
    const subscription = fakeSubscription()
    mockBrowser({ permission: 'granted', subscription })
    mockFetch((call) => {
      if (call.method === 'PUT') return json(200, { id: '78', createdAt: '2026-12-18T00:00:00Z', expirationTime: null })
      if (call.method === 'DELETE') return problem(404, 'RESOURCE_NOT_FOUND')
      return undefined
    })

    await expect(useWebPushStore().unsubscribeAndDelete()).resolves.toBe(true)
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'PUT /users/me/push-subscriptions',
      'UNSUBSCRIBE https://fcm.googleapis.com/fcm/send/abc',
      'DELETE /users/me/push-subscriptions/78',
    ])
  })
})

describe('구독 재등록(sync)', () => {
  it('권한이 granted이고 설정이 켜져 있으면 현재 구독을 다시 PUT한다', async () => {
    const subscription = fakeSubscription()
    const browser = mockBrowser({ permission: 'granted', subscription })
    mockFetch((call) => {
      if (call.path === '/users/me/notification-preferences') return json(200, { ...PREFERENCES, webPushEnabled: true })
      if (call.path === '/push/vapid-public-key') return json(200, { publicKey: VAPID_KEY })
      if (call.path === '/users/me/push-subscriptions') return json(200, { id: '77', createdAt: '2026-12-18T00:00:00Z', expirationTime: null })
      return undefined
    })

    await useWebPushStore().sync()

    expect(browser.pushManager.subscribe).not.toHaveBeenCalled()
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /users/me/notification-preferences',
      'GET /push/vapid-public-key',
      'PUT /users/me/push-subscriptions',
    ])
  })

  it('설정이 꺼져 있거나 권한이 없으면 등록하지 않는다', async () => {
    mockBrowser({ permission: 'granted' })
    mockFetch((call) => (call.path === '/users/me/notification-preferences' ? json(200, PREFERENCES) : undefined))
    await useWebPushStore().sync()
    expect(calls.map((call) => call.path)).toEqual(['/users/me/notification-preferences'])

    setActivePinia(createPinia())
    mockBrowser({ permission: 'default' })
    mockFetch(() => undefined)
    await useWebPushStore().sync()
    expect(calls).toHaveLength(0)
  })
})

describe('알림 이동 화면', () => {
  it('종류별 화면으로 보내고 모르는 종류는 홈으로 보낸다', () => {
    expect(notificationTargetPath('DAILY_REPORT')).toBe('/report')
    expect(notificationTargetPath('BUDGET_EXCEEDED')).toBe('/budget')
    expect(notificationTargetPath('UNKNOWN')).toBe('/')
  })
})
