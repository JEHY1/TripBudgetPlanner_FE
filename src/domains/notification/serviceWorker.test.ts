import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { SW_MESSAGE_NAVIGATE, SW_MESSAGE_SUBSCRIPTION_CHANGE } from './webPush'

const SOURCE = readFileSync(fileURLToPath(new URL('../../../public/sw.js', import.meta.url)), 'utf8')

type Listener = (event: Record<string, unknown>) => void

/** `public/sw.js`를 가짜 `self`에서 실행하고 등록된 이벤트 처리기를 돌려준다. */
function loadServiceWorker(windows: Array<{ url: string; focus: ReturnType<typeof vi.fn>; postMessage: ReturnType<typeof vi.fn> }> = []) {
  const listeners = new Map<string, Listener>()
  const self = {
    location: { origin: 'https://app.example.com' },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting: vi.fn(),
    registration: {
      showNotification: vi.fn(async () => undefined),
      pushManager: { subscribe: vi.fn(async () => ({})) },
    },
    clients: {
      claim: vi.fn(async () => undefined),
      matchAll: vi.fn(async () => windows),
      openWindow: vi.fn(async () => null),
    },
  }
  new Function('self', SOURCE)(self)
  /** 이벤트를 보내고 waitUntil에 넘긴 작업까지 기다린다. */
  async function dispatch(type: string, event: Record<string, unknown>) {
    let pending: Promise<unknown> = Promise.resolve()
    listeners.get(type)?.({ ...event, waitUntil: (promise: Promise<unknown>) => (pending = promise) })
    await pending
  }
  return { self, dispatch }
}

const MESSAGE = {
  payloadVersion: 1,
  notificationId: '501',
  type: 'DAILY_REPORT',
  tripId: '12',
  reportId: '90',
  title: '오늘의 소비 리포트',
  body: '오늘 52,000원을 썼어요.',
}

describe('서비스 워커', () => {
  it('push: WebPushMessage 제목·본문으로 알림을 띄우고 notificationId를 tag로 쓴다', async () => {
    const { self, dispatch } = loadServiceWorker()
    await dispatch('push', { data: { json: () => MESSAGE } })

    expect(self.registration.showNotification).toHaveBeenCalledWith('오늘의 소비 리포트', expect.objectContaining({
      body: '오늘 52,000원을 썼어요.',
      tag: '501',
      data: MESSAGE,
    }))
  })

  it('push: 본문을 읽지 못해도 기본 제목으로 알림을 띄운다', async () => {
    const { self, dispatch } = loadServiceWorker()
    await dispatch('push', { data: { json: () => { throw new SyntaxError('bad') } } })
    expect(self.registration.showNotification).toHaveBeenCalledWith('EnjoyTrip', expect.objectContaining({ body: '' }))
  })

  it('notificationclick: 열린 창이 있으면 focus 후 해당 여행 화면으로 이동시킨다', async () => {
    const client = { url: 'https://app.example.com/', focus: vi.fn(async () => undefined), postMessage: vi.fn() }
    const { self, dispatch } = loadServiceWorker([client])
    const close = vi.fn()
    await dispatch('notificationclick', { notification: { close, data: MESSAGE } })

    expect(close).toHaveBeenCalled()
    expect(client.focus).toHaveBeenCalled()
    expect(client.postMessage).toHaveBeenCalledWith({
      type: SW_MESSAGE_NAVIGATE,
      url: '/push-open?notificationId=501&type=DAILY_REPORT&tripId=12',
    })
    expect(self.clients.openWindow).not.toHaveBeenCalled()
  })

  it.each(['BUDGET_80_PERCENT', 'BUDGET_EXCEEDED', 'DAILY_TARGET_EXCEEDED'])(
    'notificationclick: 저장 직후 온 %s는 reportId가 null이어도 종류와 여행으로 이동한다',
    async (type) => {
      const { self, dispatch } = loadServiceWorker()
      await dispatch('notificationclick', { notification: { close: vi.fn(), data: { ...MESSAGE, type, reportId: null } } })
      expect(self.clients.openWindow).toHaveBeenCalledWith(`/push-open?notificationId=501&type=${type}&tripId=12`)
    },
  )

  it('notificationclick: 초대는 초대 번호도 넘긴다', async () => {
    const { self, dispatch } = loadServiceWorker()
    await dispatch('notificationclick', { notification: { close: vi.fn(), data: { ...MESSAGE, type: 'TRIP_INVITATION', invitationId: '41' } } })
    expect(self.clients.openWindow).toHaveBeenCalledWith('/push-open?notificationId=501&type=TRIP_INVITATION&tripId=12&invitationId=41')
  })

  it('notificationclick: 열린 창이 없으면 새 창을 연다', async () => {
    const { self, dispatch } = loadServiceWorker()
    await dispatch('notificationclick', { notification: { close: vi.fn(), data: { ...MESSAGE, tripId: null } } })
    expect(self.clients.openWindow).toHaveBeenCalledWith('/push-open?notificationId=501&type=DAILY_REPORT')
  })

  it('pushsubscriptionchange: 이전 옵션으로 다시 구독하고 열린 창에 재등록을 알린다', async () => {
    const client = { url: 'https://app.example.com/', focus: vi.fn(), postMessage: vi.fn() }
    const { self, dispatch } = loadServiceWorker([client])
    const options = { userVisibleOnly: true, applicationServerKey: new Uint8Array([4]) }
    await dispatch('pushsubscriptionchange', { oldSubscription: { options }, newSubscription: null })

    expect(self.registration.pushManager.subscribe).toHaveBeenCalledWith(options)
    expect(client.postMessage).toHaveBeenCalledWith({ type: SW_MESSAGE_SUBSCRIPTION_CHANGE })
  })
})
