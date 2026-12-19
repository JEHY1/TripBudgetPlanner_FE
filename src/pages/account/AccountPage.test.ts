// @vitest-environment jsdom
/** 계정 화면의 웹 푸시 스위치: 멈춘 단계에서 풀리고, 안내와 취소가 보이고, 돌아왔을 때 다시 읽는지 본다. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AccountPage from './AccountPage.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useWebPushStore, WEB_PUSH_STEP_LIMIT_MS } from '@/domains/notification/stores/webPushStore'
import { setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, usePinia } from '@/test/mountPage'

let page: Awaited<ReturnType<typeof mountPages>>
let router: ReturnType<typeof createTestRouter>
let permission: NotificationPermission
let requestPermission: ReturnType<typeof vi.fn>
let webPushEnabled: boolean

const pushSwitch = () => [...page.root.querySelectorAll<HTMLInputElement>('input[role=switch]')].at(-1)!
const notice = () => page.root.querySelector('.push-notice')!

beforeEach(async () => {
  usePinia()
  localStorage.clear()
  setAccessToken('token')
  permission = 'default'
  webPushEnabled = false
  requestPermission = vi.fn(() => new Promise(() => undefined))
  const subscription = {
    options: {},
    toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: async () => true,
  }
  let current: typeof subscription | null = null
  const registration = {
    active: {},
    pushManager: { getSubscription: async () => current, subscribe: async () => (current = subscription) },
  }
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', {
    get permission() {
      return permission
    },
    requestPermission,
  })
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.stubGlobal('navigator', {
    userAgent: 'Mozilla/5.0 (Linux; Android 10; K) SamsungBrowser/31.0 Chrome/143.0.0.0 Mobile Safari/537.36',
    platform: 'Linux',
    maxTouchPoints: 5,
    serviceWorker: { getRegistration: async () => registration, ready: Promise.resolve(registration) },
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/push/vapid-public-key')) return json({ publicKey: 'AQAB' })
      if (url.endsWith('/push-subscriptions')) return json({ id: '1' })
      if (init.method === 'PUT') webPushEnabled = JSON.parse(String(init.body)).webPushEnabled
      return json({
        dailyReportInAppEnabled: true,
        budget80Enabled: true,
        budgetExceededEnabled: true,
        dailyTargetExceededEnabled: true,
        webPushEnabled,
        timeZone: 'Asia/Seoul',
      })
    }),
  )
  useAuthStore().user = { id: 'user-a', loginId: 'a', nickname: 'A' }
  router = createTestRouter({ account: AccountPage })
  page = await mountPages(router, '/account')
})

afterEach(() => {
  page.unmount()
  setAccessToken(null)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function clickUntilStalled() {
  vi.useFakeTimers()
  pushSwitch().click()
  expect(requestPermission).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(0)
  expect(pushSwitch().disabled).toBe(true)
  expect(notice().textContent).toContain('허용을 눌러 주세요')
  await vi.advanceTimersByTimeAsync(WEB_PUSH_STEP_LIMIT_MS.permission)
  vi.useRealTimers()
}

it('권한 답이 없으면 스위치가 풀리고 삼성 인터넷 설치 앱 안내와 취소 단추가 보인다', async () => {
  await clickUntilStalled()
  expect(pushSwitch().disabled).toBe(false)
  expect(pushSwitch().checked).toBe(false)
  expect(notice().textContent).toContain('휴대폰에 뜬 알림 허용 창을 확인해 주세요')
  expect(notice().textContent).toContain('애플리케이션 → EnjoyTrip → 알림')
  expect(notice().querySelector('.error')).toBeNull()

  button(page.root, '켜기 취소').click()
  await settle()
  expect(notice().textContent).toBe('')
  permission = 'granted'
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(pushSwitch().checked).toBe(false)
  expect(webPushEnabled).toBe(false)
})

it('설정에서 허용하고 돌아오면 이어서 켜지고 스위치도 켜진다', async () => {
  await clickUntilStalled()
  permission = 'granted'
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(webPushEnabled).toBe(true)
  expect(pushSwitch().checked).toBe(true)
  expect(pushSwitch().disabled).toBe(false)
  expect(notice().textContent).toContain('웹 푸시를 켰어요')
  expect(requestPermission).toHaveBeenCalledTimes(1)
})

it('안내를 본 뒤 화면을 떠나면 늦게 허용해도 켜지 않는다', async () => {
  await clickUntilStalled()
  await router.push('/')
  permission = 'granted'
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  expect(webPushEnabled).toBe(false)
  expect(useWebPushStore().subscribed).toBe(false)
})
