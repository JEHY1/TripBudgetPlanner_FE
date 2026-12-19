/** 웹 푸시 켜기의 어느 단계가 끝나지 않거나 늦게 끝나도 스위치와 구독, 서버 등록이 맞는지 본다. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { setAccessToken } from '@/shared/api/client'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useNotificationStore } from './stores/notificationStore'
import { useWebPushStore, WEB_PUSH_OFF_LIMIT_MS, WEB_PUSH_STEP_LIMIT_MS as LIMIT } from './stores/webPushStore'
import { base64UrlToUint8Array, getActiveServiceWorkerRegistration } from './webPush'

const VAPID_KEY = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8'
const never = new Promise<never>(() => undefined)

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

/** 실제 브라우저와 서버가 갖는 상태. 테스트는 이 값과 화면 상태가 맞는지 본다. */
let calls: string[]
let browserSubscription: PushSubscription | null
let serverSubscriptions: Set<string>
let serverEnabled: boolean
let subscriptionCount: number
/** 요청을 붙잡아 두는 자리. `메서드 경로`에 Promise를 넣으면 그것이 끝난 뒤 처리한다. */
let gates: Record<string, Promise<unknown>>
let notification: { permission: NotificationPermission; requestPermission: ReturnType<typeof vi.fn> }
let pushManager: { getSubscription: ReturnType<typeof vi.fn>; subscribe: ReturnType<typeof vi.fn> }
let registration: Record<string, unknown>
let serviceWorker: Record<string, unknown>
let documentEvents: EventTarget & { visibilityState?: string }

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const preferences = () => ({
  dailyReportInAppEnabled: true,
  budget80Enabled: true,
  budgetExceededEnabled: true,
  dailyTargetExceededEnabled: true,
  webPushEnabled: serverEnabled,
  timeZone: 'Asia/Seoul',
})

function createSubscription(): PushSubscription {
  const endpoint = `https://push.example/${++subscriptionCount}`
  const created = {
    endpoint,
    options: { applicationServerKey: base64UrlToUint8Array(VAPID_KEY).buffer },
    toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(async () => {
      calls.push('UNSUBSCRIBE')
      if (browserSubscription === (created as unknown)) browserSubscription = null
      return true
    }),
  }
  return created as unknown as PushSubscription
}

const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const count = (call: string) => calls.filter((item) => item === call).length
const PUT_SUBSCRIPTION = 'PUT /users/me/push-subscriptions'
const PUT_PREFERENCES = 'PUT /users/me/notification-preferences'

/** 켜지지 않은 상태: 화면, 브라우저 구독, 서버 등록이 모두 없다. */
function expectOff() {
  const store = useWebPushStore()
  expect(store.subscribed).toBe(false)
  expect(store.busy).toBe(false)
  expect(store.enabling).toBe(false)
  expect(store.subscriptionId).toBeNull()
  expect(browserSubscription).toBeNull()
  expect([...serverSubscriptions]).toEqual([])
  expect(serverEnabled).toBe(false)
}

function expectOn() {
  const store = useWebPushStore()
  expect(store.result).toBe('enabled')
  expect(store.subscribed).toBe(true)
  expect(store.busy).toBe(false)
  expect(store.enabling).toBe(false)
  expect(browserSubscription).not.toBeNull()
  expect([...serverSubscriptions]).toEqual([browserSubscription!.endpoint])
  expect(serverEnabled).toBe(true)
}

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  setAccessToken('token')
  calls = []
  gates = {}
  browserSubscription = null
  serverSubscriptions = new Set()
  serverEnabled = false
  subscriptionCount = 0
  notification = { permission: 'default', requestPermission: vi.fn(async () => (notification.permission = 'granted')) }
  pushManager = {
    getSubscription: vi.fn(async () => browserSubscription),
    subscribe: vi.fn(async () => (browserSubscription = createSubscription())),
  }
  registration = { active: {}, pushManager }
  serviceWorker = {
    getRegistration: vi.fn(async () => registration),
    register: vi.fn(async () => registration),
    ready: Promise.resolve(registration),
  }
  documentEvents = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  vi.stubGlobal('document', documentEvents)
  vi.stubGlobal('Notification', notification)
  vi.stubGlobal('window', { PushManager: class {}, Notification: notification, matchMedia: () => ({ matches: true }) })
  vi.stubGlobal('navigator', { userAgent: 'Android SamsungBrowser/31.0', platform: 'Linux', maxTouchPoints: 5, serviceWorker })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const path = url.replace(/^.*\/api\/v1/, '')
      const call = `${init.method} ${path}`
      calls.push(call)
      await gates[call]
      if (path === '/push/vapid-public-key') return json({ publicKey: VAPID_KEY })
      if (call === PUT_SUBSCRIPTION) {
        const { endpoint } = JSON.parse(String(init.body)) as { endpoint: string }
        serverSubscriptions.add(endpoint)
        return json({ id: endpoint.split('/').pop(), createdAt: '', expirationTime: null })
      }
      if (init.method === 'DELETE') {
        const deleted = serverSubscriptions.delete(`https://push.example/${path.split('/').pop()}`)
        return deleted ? new Response(null, { status: 204 }) : json({ code: 'RESOURCE_NOT_FOUND' }, 404)
      }
      if (call === PUT_PREFERENCES) serverEnabled = JSON.parse(String(init.body)).webPushEnabled
      if (path === '/users/me/notification-preferences') return json(preferences())
      return new Response(null, { status: 204 })
    }),
  )
})

afterEach(() => {
  setAccessToken(null)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('권한 요청', () => {
  it('enable()을 부른 그 자리에서(첫 await 전에) 요청하고, 그 전에 다른 비동기 작업을 하지 않는다', async () => {
    void useWebPushStore().enable()
    expect(notification.requestPermission).toHaveBeenCalledTimes(1)
    expect(calls).toEqual([])
    expect(serviceWorker.getRegistration).not.toHaveBeenCalled()
    await advance()
    expectOn()
  })

  it('Promise가 끝나지 않고 옛 콜백으로만 답하는 브라우저(삼성 인터넷 보고)에서도 켜진다', async () => {
    notification.requestPermission.mockImplementation((callback: (answer: string) => void) => {
      setTimeout(() => {
        notification.permission = 'granted'
        callback('granted')
      }, 1000)
      return never
    })
    const enabled = useWebPushStore().enable()
    await advance(1000)
    await expect(enabled).resolves.toBe('enabled')
    expectOn()
  })

  it('Promise도 콜백도 오지 않으면 권한 값이 허용으로 바뀐 것을 보고 이어서 켠다', async () => {
    notification.requestPermission.mockReturnValue(never)
    const enabled = useWebPushStore().enable()
    await advance(2000)
    notification.permission = 'granted'
    await advance(500)
    await expect(enabled).resolves.toBe('enabled')
  })

  it('이미 허용된 상태면 끝나지 않을 수 있는 요청을 부르지 않는다', async () => {
    notification.permission = 'granted'
    notification.requestPermission.mockReturnValue(never)
    await expect(useWebPushStore().enable()).resolves.toBe('enabled')
    expect(notification.requestPermission).not.toHaveBeenCalled()
  })

  it('답이 없으면 실패가 아닌 안내로 바꾸고 스위치를 풀며, 늦게 허용하면 이어서 켠다', async () => {
    const answer = deferred<NotificationPermission>()
    notification.requestPermission.mockReturnValue(answer.promise)
    const store = useWebPushStore()
    const enabled = store.enable()
    await advance(LIMIT.permission - 1)
    expect(store.busy).toBe(true)
    await advance(1)
    await expect(enabled).resolves.toBe('permission-pending')
    expect(store.busy).toBe(false)
    expect(store.enabling).toBe(true)

    // 다시 눌러도 새로 요청하지 않는다.
    await expect(store.enable()).resolves.toBe('permission-pending')
    expect(notification.requestPermission).toHaveBeenCalledTimes(1)

    await advance(60_000)
    answer.resolve('granted')
    await advance()
    expectOn()
    expect(count(PUT_SUBSCRIPTION)).toBe(1)
  })

  it('늦게 거절하면 켜지 않고 거절 안내로 바꾼다', async () => {
    const answer = deferred<NotificationPermission>()
    notification.requestPermission.mockReturnValue(answer.promise)
    const store = useWebPushStore()
    void store.enable()
    await advance(LIMIT.permission)
    notification.permission = 'denied'
    answer.resolve('denied')
    await advance()
    expect(store.result).toBe('denied')
    expectOff()
    expect(calls).toEqual([])
  })

  it('고르지 않고 닫으면(default) 다시 물을 수 있다', async () => {
    notification.requestPermission.mockResolvedValueOnce('default')
    const store = useWebPushStore()
    await expect(store.enable()).resolves.toBe('dismissed')
    await expect(store.enable()).resolves.toBe('enabled')
    expect(notification.requestPermission).toHaveBeenCalledTimes(2)
  })

  it('이미 차단됐는데 답이 없으면 허용 창 대신 차단 안내를 한다', async () => {
    notification.permission = 'denied'
    notification.requestPermission.mockReturnValue(never)
    const enabled = useWebPushStore().enable()
    await advance(LIMIT.permission)
    await expect(enabled).resolves.toBe('denied')
  })
})

describe('끝나지 않는 단계', () => {
  it.each<[string, string, number, () => void]>([
    ['VAPID 키', 'server-timeout', LIMIT.server, () => (gates['GET /push/vapid-public-key'] = never)],
    ['서비스 워커 확인', 'worker-timeout', LIMIT.worker, () => (serviceWorker.getRegistration = () => never)],
    [
      '서비스 워커 활성화',
      'worker-timeout',
      LIMIT.worker,
      () => {
        registration.active = null
        registration.installing = new EventTarget()
        serviceWorker.ready = never
      },
    ],
    ['getSubscription', 'subscribe-timeout', LIMIT.subscribe, () => pushManager.getSubscription.mockReturnValue(never)],
    ['subscribe', 'subscribe-timeout', LIMIT.subscribe, () => pushManager.subscribe.mockReturnValue(never)],
    ['구독 등록', 'server-timeout', LIMIT.server, () => (gates[PUT_SUBSCRIPTION] = never)],
    ['설정 저장', 'server-timeout', LIMIT.server, () => (gates[PUT_PREFERENCES] = never)],
  ])('%s: 스위치를 풀고 이유를 알린다', async (_name, expected, limit, hang) => {
    hang()
    const store = useWebPushStore()
    const enabled = store.enable()
    await advance(limit - 1)
    expect(store.busy).toBe(true)
    await advance(1)
    await expect(enabled).resolves.toBe(expected)
    expect(store.busy).toBe(false)
    expect(store.result).toBe(expected)
  })

  it('다시 눌러도 subscribe와 등록이 겹치지 않고, 늦게 끝나면 한 번만 등록해 켠다', async () => {
    const gate = deferred<void>()
    pushManager.subscribe.mockImplementation(async () => {
      await gate.promise
      return (browserSubscription = createSubscription())
    })
    const store = useWebPushStore()
    void store.enable()
    await advance(LIMIT.subscribe)
    await store.enable()
    store.cancelEnable()
    void store.enable()
    await advance(LIMIT.subscribe)
    expect(store.result).toBe('subscribe-timeout')
    gate.resolve()
    await advance()
    expectOn()
    expect(pushManager.subscribe).toHaveBeenCalledTimes(1)
    expect(count(PUT_SUBSCRIPTION)).toBe(1)
  })

  it('끄기: 해제가 끝나지 않아도 D22의 다음 단계로 가고 스위치를 푼다', async () => {
    const store = useWebPushStore()
    await store.enable()
    vi.mocked(browserSubscription!.unsubscribe).mockReturnValue(never)
    calls = []
    void store.disable()
    await advance(WEB_PUSH_OFF_LIMIT_MS)
    expect(calls).toEqual(['DELETE /users/me/push-subscriptions/1', PUT_PREFERENCES])
    expect(store.busy).toBe(false)
    expect(store.result).toBe('disabled')
    expect(serverEnabled).toBe(false)
  })

  it('끄기: 설정 저장이 끝나지 않으면 확인하지 못했다고 알리고 스위치를 푼다', async () => {
    const store = useWebPushStore()
    await store.enable()
    gates[PUT_PREFERENCES] = never
    const disabled = store.disable().catch((error: Error) => error.message)
    await advance(LIMIT.server)
    await expect(disabled).resolves.toBe('TIMEOUT')
    expect(store.busy).toBe(false)
    expect(store.result).toBe('disable-failed')
  })

  it('로그아웃: 구독 확인과 해제 요청이 끝나지 않아도 로그아웃한다', async () => {
    const store = useWebPushStore()
    await store.enable()
    pushManager.getSubscription.mockReturnValue(never)
    gates['DELETE /users/me/push-subscriptions/1'] = never
    const auth = useAuthStore()
    auth.user = { id: 'user-a', loginId: 'a', nickname: 'A' }
    void auth.logout()
    await advance(WEB_PUSH_OFF_LIMIT_MS * 2)
    expect(calls.at(-1)).toBe('POST /auth/logout')
    expect(auth.user).toBeNull()
  })
})

describe('늦은 결과와 그 뒤의 선택', () => {
  /** `subscribe()`가 제한 시간을 넘긴 상태로 만든다. */
  async function stallSubscribe() {
    const gate = deferred<void>()
    pushManager.subscribe.mockImplementationOnce(async () => {
      await gate.promise
      return (browserSubscription = createSubscription())
    })
    const store = useWebPushStore()
    void store.enable()
    await advance(LIMIT.subscribe)
    expect(store.result).toBe('subscribe-timeout')
    return { store, gate }
  }

  it('취소한 뒤 허용해도 켜지 않고, 돌아와도 자동으로 등록하지 않는다', async () => {
    const answer = deferred<NotificationPermission>()
    notification.requestPermission.mockReturnValue(answer.promise)
    const store = useWebPushStore()
    void store.enable()
    await advance(LIMIT.permission)
    store.cancelEnable()
    notification.permission = 'granted'
    answer.resolve('granted')
    await advance()
    await store.refreshDevice()
    expectOff()
    expect(calls).toEqual([])
  })

  it('끈 뒤 끝난 구독은 해제하고 서버에 등록하지 않는다', async () => {
    const { store, gate } = await stallSubscribe()
    await store.disable()
    gate.resolve()
    await advance()
    expectOff()
    expect(count(PUT_SUBSCRIPTION)).toBe(0)
  })

  it('취소한 뒤 끝난 서버 등록은 지운다', async () => {
    const gate = deferred<void>()
    gates[PUT_SUBSCRIPTION] = gate.promise
    const store = useWebPushStore()
    void store.enable()
    await advance(LIMIT.server)
    store.cancelEnable()
    gate.resolve()
    await advance()
    expectOff()
  })

  it.each(['취소', '끄기'])('%s 뒤 끝난 켜기 저장은 끈 값으로 되돌린다', async (how) => {
    const gate = deferred<void>()
    gates[PUT_PREFERENCES] = gate.promise
    const store = useWebPushStore()
    void store.enable()
    await advance(LIMIT.server)
    expect(store.result).toBe('server-timeout')
    if (how === '취소') store.cancelEnable()
    else void store.disable().catch(() => undefined)
    await advance()
    gate.resolve()
    await advance()
    expectOff()
    expect(useNotificationStore().preferences?.webPushEnabled).toBe(false)
  })

  it('로그아웃한 뒤 끝난 구독은 이 기기에서 해제하고 서버에는 아무것도 보내지 않는다', async () => {
    const { gate } = await stallSubscribe()
    const auth = useAuthStore()
    auth.user = { id: 'user-a', loginId: 'a', nickname: 'A' }
    await auth.logout()
    calls = []
    gate.resolve()
    await advance()
    expectOff()
    expect(calls).toEqual(['UNSUBSCRIBE'])
  })

  it('다른 계정으로 바뀐 뒤 늦게 허용해도 새 계정에 등록하지 않는다', async () => {
    const answer = deferred<NotificationPermission>()
    notification.requestPermission.mockReturnValue(answer.promise)
    const auth = useAuthStore()
    auth.user = { id: 'user-a', loginId: 'a', nickname: 'A' }
    void useWebPushStore().enable()
    await advance(LIMIT.permission)
    auth.clearSession()
    auth.user = { id: 'user-b', loginId: 'b', nickname: 'B' }
    notification.permission = 'granted'
    answer.resolve('granted')
    await advance()
    expectOff()
    expect(calls).toEqual([])
  })

  it('안내를 본 뒤 화면을 떠나면 그만두고, 제한 시간 안이면 끝까지 켠다', async () => {
    const { store, gate } = await stallSubscribe()
    store.closeScreen()
    gate.resolve()
    await advance()
    expectOff()

    store.openScreen()
    void store.enable()
    store.closeScreen()
    await advance()
    expectOn()
  })

  it('떠난 화면에서 제한 시간을 넘기면 늦은 결과를 받지 않는다', async () => {
    const answer = deferred<NotificationPermission>()
    notification.requestPermission.mockReturnValue(answer.promise)
    const store = useWebPushStore()
    const enabled = store.enable()
    store.closeScreen()
    await advance(LIMIT.permission)
    await expect(enabled).resolves.toBe('cancelled')
    answer.resolve('granted')
    await advance()
    expectOff()
  })

  it('끄기가 늦어 다시 켜도 이전 해제가 새 구독을 지우지 않는다', async () => {
    const store = useWebPushStore()
    await store.enable()
    const gate = deferred<void>()
    const old = browserSubscription!
    vi.mocked(old.unsubscribe).mockImplementation(async () => {
      await gate.promise
      browserSubscription = null
      return true
    })
    void store.disable()
    await advance(WEB_PUSH_OFF_LIMIT_MS)
    void store.enable()
    await advance(1000)
    expect(pushManager.subscribe).toHaveBeenCalledTimes(1)
    gate.resolve()
    await advance()
    expectOn()
    expect(browserSubscription).not.toBe(old)
  })

  it('끄기 저장이 늦어 다시 켜도 마지막 선택(켜기)이 서버에 남는다', async () => {
    const store = useWebPushStore()
    await store.enable()
    const gate = deferred<void>()
    gates[PUT_PREFERENCES] = gate.promise
    void store.disable().catch(() => undefined)
    await advance(LIMIT.server)
    void store.enable()
    await advance()
    gate.resolve()
    await advance()
    expectOn()
  })
})

describe('설정에서 허용하고 돌아왔을 때', () => {
  it('기다리던 켜기는 visibilitychange에서 허용을 알아채고 이어진다', async () => {
    notification.requestPermission.mockReturnValue(never)
    const store = useWebPushStore()
    void store.enable()
    await advance(10 * 60_000)
    expect(store.result).toBe('permission-pending')
    notification.permission = 'granted'
    documentEvents.dispatchEvent(new Event('visibilitychange'))
    await advance()
    expectOn()
  })

  it('거절로 끝난 뒤 허용하면 상태만 다시 읽고 권한 창을 띄우지 않는다', async () => {
    notification.requestPermission.mockImplementation(async () => (notification.permission = 'denied'))
    const store = useWebPushStore()
    await store.enable()
    expect(store.result).toBe('denied')
    notification.permission = 'granted'
    await store.refreshDevice()
    expect(store.permission).toBe('granted')
    expect(store.result).toBe('permission-granted')
    expect(store.subscribed).toBe(false)
    expect(notification.requestPermission).toHaveBeenCalledTimes(1)
  })

  it('다른 기기에서 켠 계정이면 앱 시작 때처럼 이 기기를 등록한다', async () => {
    serverEnabled = true
    const store = useWebPushStore()
    await useNotificationStore().loadPreferences()
    await store.refreshDevice()
    expect(store.subscribed).toBe(false)
    notification.permission = 'granted'
    await store.refreshDevice()
    expect(store.subscribed).toBe(true)
    expect(serverSubscriptions.size).toBe(1)
  })

  it('브라우저에서 구독이 사라졌으면 켜진 것으로 보지 않는다', async () => {
    const store = useWebPushStore()
    await store.enable()
    browserSubscription = null
    serverEnabled = false
    await useNotificationStore().loadPreferences()
    await store.refreshDevice()
    expect(store.subscribed).toBe(false)
  })
})

describe('서비스 워커 활성화', () => {
  it('등록이 있어도 활성 워커가 없으면 활성화된 등록을 기다린다', async () => {
    const active = { active: {}, pushManager }
    const ready = deferred<typeof active>()
    registration = { active: null, waiting: new EventTarget(), pushManager }
    serviceWorker.ready = ready.promise
    const found = getActiveServiceWorkerRegistration()
    ready.resolve(active)
    await expect(found).resolves.toBe(active)
    expect(serviceWorker.register).not.toHaveBeenCalled()
  })

  it('설치가 실패하면 끝나지 않는 ready를 기다리지 않고 실패로 본다', async () => {
    const worker = Object.assign(new EventTarget(), { state: 'installing' })
    registration = { active: null, installing: worker, pushManager }
    serviceWorker.ready = never
    const found = getActiveServiceWorkerRegistration()
    await advance()
    worker.state = 'redundant'
    registration.installing = null
    const failed = expect(found).rejects.toThrow('SERVICE_WORKER_INSTALL_FAILED')
    worker.dispatchEvent(new Event('statechange'))
    await failed
  })
})
