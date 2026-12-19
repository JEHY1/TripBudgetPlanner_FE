// @vitest-environment jsdom
/** 회원 탈퇴(계약 D38): 결과별 화면, 지우는 순서와 범위, 응답을 못 받았을 때의 확인. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWebHistory } from 'vue-router'
import AccountPage from './AccountPage.vue'
import { rateLimitText } from './composables/useWithdrawal'
import { installSessionExpiredHandler } from '@/app/sessionExpiry'
import { installWithdrawalTabSync } from '@/app/withdrawalExit'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { DRAFT_STORAGE_KEY, useDraftStore } from '@/domains/auth/stores/draftStore'
import { WITHDRAWAL_LIMIT_MS, WITHDRAWN_SIGNAL_KEY } from '@/domains/auth/stores/withdrawalStore'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'
import { PUSH_SUBSCRIPTION_ID_KEY, WEB_PUSH_OFF_LIMIT_MS } from '@/domains/notification/stores/webPushStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { apiRequest, configureSessionExpiredHandler, setAccessToken } from '@/shared/api/client'
import { replaceDocument } from '@/shared/utils/navigation'
import { button, createTestRouter, json, mountPages, settle, type, usePinia } from '@/test/mountPage'

vi.mock('@/shared/utils/navigation', () => ({ replaceDocument: vi.fn() }))

const PASSWORD = 'secret-password'
const WITHDRAWAL = 'POST /users/me/withdrawal'
const DATA_A = 'enjoytrip:trip-data:v2:user-a'
const OLD_DATA_A = 'enjoytrip:trip-data:v1:user-a'
const DATA_B = 'enjoytrip:trip-data:v2:user-b'
const DONE_URL = '/login?message=withdrawn'

type Reply = () => Response | Promise<Response>
const noContent = () => new Response(null, { status: 204 })
const problem = (status: number, code: string, headers = {}) => () => json({ code }, status, headers)
const unauthorized = problem(401, 'UNAUTHORIZED')
const offline = () => Promise.reject(new TypeError('offline'))

let page: Awaited<ReturnType<typeof mountPages>>
let router: ReturnType<typeof createTestRouter>
let calls: string[]
let sent: Array<{ headers: Headers; body: unknown }>
let replies: Record<string, Reply>
let unsubscribe: ReturnType<typeof vi.fn>

const count = (call: string) => calls.filter((item) => item === call).length
const passwordInput = () => page.root.querySelector<HTMLInputElement>('#withdrawal-password')!
const dialog = () => page.overlay.querySelector('[role=dialog]')
const step = () => router.currentRoute.value.query.step

beforeEach(async () => {
  usePinia()
  vi.mocked(replaceDocument).mockClear()
  localStorage.clear()
  sessionStorage.clear()
  localStorage.setItem(DATA_A, '{"currentId":"t-1","extras":{"t-1":{"removedPlaces":[],"pendingExpenses":[{"memo":"옛 지출"}]}}}')
  localStorage.setItem(OLD_DATA_A, '{}')
  localStorage.setItem(DATA_B, '{"currentId":"t-9","extras":{}}')
  localStorage.setItem(PUSH_SUBSCRIPTION_ID_KEY, '77')
  calls = []
  sent = []
  unsubscribe = vi.fn(async () => {
    calls.push('UNSUBSCRIBE')
    return true
  })
  const registration = { active: {}, pushManager: { getSubscription: async () => ({ unsubscribe }) } }
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', { permission: 'granted' })
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.stubGlobal('navigator', {
    userAgent: 'Android Chrome',
    platform: 'Linux',
    maxTouchPoints: 5,
    serviceWorker: { getRegistration: async () => registration, ready: Promise.resolve(registration) },
  })
  replies = {
    [WITHDRAWAL]: noContent,
    'POST /auth/refresh': () => json({ accessToken: 'token-2', tokenType: 'Bearer', expiresIn: 900 }),
    'GET /users/me': () => json({ id: 'user-a', loginId: 'a', nickname: 'A' }),
    'GET /users/me/notification-preferences': () =>
      json({
        dailyReportInAppEnabled: true,
        budget80Enabled: true,
        budgetExceededEnabled: true,
        dailyTargetExceededEnabled: true,
        webPushEnabled: false,
        timeZone: 'Asia/Seoul',
      }),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit) => {
      const call = `${init.method} ${url.replace(/^.*\/api\/v1/, '')}`
      calls.push(call)
      if (call === WITHDRAWAL) sent.push({ headers: new Headers(init.headers), body: JSON.parse(String(init.body)) })
      return new Promise<Response>((resolve, reject) => {
        const abort = () => reject(new DOMException('aborted', 'AbortError'))
        if (init.signal?.aborted) abort()
        init.signal?.addEventListener('abort', abort)
        Promise.resolve((replies[call] ?? (() => json({})))()).then(resolve, reject)
      })
    }),
  )
  useAuthStore().user = { id: 'user-a', loginId: 'a', nickname: 'A' }
  setAccessToken('token-1')
  const trips = useTripStore()
  trips.setOwner('user-a')
  trips.workspaces = [{ trip: { id: 't-1', name: '내 여행' } }] as unknown as typeof trips.workspaces
  window.history.replaceState(null, '', '/')
  router = createTestRouter({ account: AccountPage }, createWebHistory())
  installSessionExpiredHandler(router)
  page = await mountPages(router, '/account')
  calls.length = 0
})

afterEach(() => {
  page.unmount()
  setAccessToken(null)
  configureSessionExpiredHandler(() => undefined)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** popstate는 실제 시간이 지나야 온다. */
async function wait() {
  await new Promise((resolve) => setTimeout(resolve, 30))
  await settle()
}
async function openSheet() {
  button(page.root, '회원 탈퇴').click()
  await settle()
  type(passwordInput(), PASSWORD)
  page.root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
  await settle()
}
async function confirmWithdrawal() {
  await openSheet()
  button(page.overlay, '탈퇴하기').click()
  await wait()
}
const everythingStored = () =>
  JSON.stringify([window.history.state, location.href, { ...sessionStorage }, { ...localStorage }, calls])

function expectErased() {
  expect(Object.keys(localStorage)).toEqual([DATA_B])
  expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()
  expect(useAuthStore().user).toBeNull()
  expect(useTripStore().workspaces).toHaveLength(0)
  expect(useNotificationStore().preferences).toBeNull()
}
function expectKept() {
  expect(Object.keys(localStorage).sort()).toEqual([PUSH_SUBSCRIPTION_ID_KEY, OLD_DATA_A, DATA_A, DATA_B].sort())
  expect(useAuthStore().user?.id).toBe('user-a')
  expect(useTripStore().workspaces).toHaveLength(1)
  expect(unsubscribe).not.toHaveBeenCalled()
  expect(replaceDocument).not.toHaveBeenCalled()
}

describe('확인 화면', () => {
  it('지워지는 것과 되돌릴 수 없음을 알리고, 비밀번호와 마지막 확인이 있어야만 보낸다', async () => {
    button(page.root, '회원 탈퇴').click()
    await settle()
    const text = page.root.textContent!
    for (const fact of ['되돌릴 수 없어요', '장소, 예산, 소비, 리포트', '영수증과 사진', '알림과 알림 설정', '모든 기기에서 로그아웃', '다시 가입해도 기록은 돌아오지 않아요', '최대 14일']) {
      expect(text).toContain(fact)
    }
    expect(document.activeElement?.textContent).toContain('되돌릴 수 없어요')
    expect(passwordInput().autocomplete).toBe('current-password')
    expect(page.root.querySelector('label[for=withdrawal-password]')?.textContent).toBe('현재 비밀번호')

    page.root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await settle()
    expect(dialog()).toBeNull()
    expect(page.root.querySelector('#withdrawal-password-error')?.textContent).toContain('입력해 주세요')
    expect(passwordInput().getAttribute('aria-describedby')).toBe('withdrawal-password-error')
    expect(document.activeElement).toBe(passwordInput())

    type(passwordInput(), PASSWORD)
    page.root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await settle()
    expect(dialog()).not.toBeNull()
    expect(dialog()!.contains(document.activeElement)).toBe(true)
    expect(calls).toEqual([])
  })

  it('뒤로 가기는 시트 → 안내 → 계정으로 한 단계씩 가고, 계정으로 돌아가면 비밀번호를 지운다', async () => {
    await openSheet()
    router.back()
    await wait()
    expect(dialog()).toBeNull()
    expect(passwordInput().value).toBe(PASSWORD)
    router.back()
    await wait()
    expect(step()).toBeUndefined()
    expect(document.activeElement?.textContent).toBe('회원 탈퇴')
    router.forward()
    await wait()
    expect(passwordInput().value).toBe('')
    expect(calls).toEqual([])
  })

  it('비밀번호는 요청 본문에만 있고 저장소, 주소, 기록 어디에도 남지 않는다', async () => {
    await openSheet()
    expect(everythingStored()).not.toContain(PASSWORD)
    window.dispatchEvent(new Event('pagehide'))
    replies[WITHDRAWAL] = problem(500, 'INTERNAL_ERROR')
    button(page.overlay, '탈퇴하기').click()
    await wait()
    expect(sent[0].body).toEqual({ currentPassword: PASSWORD })
    expect(sent[0].headers.get('Authorization')).toBe('Bearer token-1')
    expect(sent[0].headers.has('Idempotency-Key')).toBe(false)
    expect(sent[0].headers.has('X-Refresh-Request')).toBe(false)
    expect(everythingStored()).not.toContain(PASSWORD)
    expect(passwordInput().value).toBe('')
  })
})

describe('탈퇴 성공', () => {
  it('탈퇴 성공 뒤에만 구독을 해제하고, 이 사용자의 데이터만 지운 뒤 로그인 화면을 새로 연다', async () => {
    useDraftStore().register(() => ({ memo: '작성 중' }))
    useDraftStore().capture('user-a', '/record')
    await confirmWithdrawal()
    expect(calls).toEqual([WITHDRAWAL, 'UNSUBSCRIBE'])
    expectErased()
    expect(replaceDocument).toHaveBeenCalledExactlyOnceWith(DONE_URL)
  })

  it('처리 중에는 다시 누르기, 닫기, 뒤로 가기, 다른 이동을 막고 진행을 알린다', async () => {
    let finish!: (response: Response) => void
    replies[WITHDRAWAL] = () => new Promise((resolve) => (finish = resolve))
    await confirmWithdrawal()
    expect(dialog()!.textContent).toContain('30초 정도 걸릴 수 있으니')
    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)
    expect(leaving.defaultPrevented).toBe(true)

    button(page.overlay, '처리하고 있어요').click()
    button(page.overlay, '취소').click()
    page.overlay.querySelector<HTMLElement>('[aria-label=닫기]')!.click()
    page.overlay.querySelector<HTMLElement>('.backdrop')!.click()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    router.back()
    await wait()
    await router.push('/history')
    await wait()
    expect(router.currentRoute.value.fullPath).toBe('/account?step=3')
    expect(location.search).toBe('?step=3')
    expect(dialog()).not.toBeNull()
    expectKept()

    finish(noContent())
    await wait()
    expect(count(WITHDRAWAL)).toBe(1)
    expectErased()
    const after = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(after)
    expect(after.defaultPrevented).toBe(false)
  })

  it('구독 해제가 실패해도 정리하고 이동한다', async () => {
    unsubscribe.mockRejectedValue(new Error('fail'))
    await confirmWithdrawal()
    expectErased()
    expect(replaceDocument).toHaveBeenCalledWith(DONE_URL)
  })

  it('구독 해제가 끝나지 않으면 데이터는 바로 지우고 제한 시간 뒤 이동한다', async () => {
    unsubscribe.mockReturnValue(new Promise(() => undefined))
    await openSheet()
    vi.useFakeTimers()
    button(page.overlay, '탈퇴하기').click()
    await vi.advanceTimersByTimeAsync(0)
    expectErased()
    expect(replaceDocument).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(WEB_PUSH_OFF_LIMIT_MS)
    expect(replaceDocument).toHaveBeenCalledWith(DONE_URL)
  })

  it('늦게 도착한 응답과 예약된 안 읽은 수 확인이 지운 데이터를 되살리거나 요청을 보내지 않는다', async () => {
    let renamed!: (response: Response) => void
    let loaded!: (response: Response) => void
    replies['PATCH /users/me'] = () => new Promise((resolve) => (renamed = resolve))
    replies['GET /users/me/notification-preferences'] = () => new Promise((resolve) => (loaded = resolve))
    void useAuthStore().updateNickname('새 이름')
    void useNotificationStore().loadPreferences()
    useNotificationStore().scheduleUnreadRefresh()
    await openSheet()
    calls.length = 0
    vi.useFakeTimers()
    button(page.overlay, '탈퇴하기').click()
    await vi.advanceTimersByTimeAsync(0)
    renamed(json({ id: 'user-a', loginId: 'a', nickname: '새 이름' }))
    loaded(json({ webPushEnabled: true }))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toEqual([WITHDRAWAL, 'UNSUBSCRIBE'])
    expectErased()
  })

  it('401이면 refresh를 한 번 하고 새 토큰으로 다시 보낸다', async () => {
    const answers = [unauthorized, noContent]
    replies[WITHDRAWAL] = () => answers.shift()!()
    await confirmWithdrawal()
    expect(calls).toEqual([WITHDRAWAL, 'POST /auth/refresh', WITHDRAWAL, 'UNSUBSCRIBE'])
    expect(sent[1].headers.get('Authorization')).toBe('Bearer token-2')
    expectErased()
  })
})

describe('거절된 탈퇴', () => {
  it.each([
    ['INVALID_CURRENT_PASSWORD', '현재 비밀번호가 맞지 않아요'],
    ['VALIDATION_ERROR', '현재 비밀번호를 다시 입력해 주세요'],
  ])('%s는 비밀번호 칸에 알리고 다시 보내지 않는다', async (code, text) => {
    replies[WITHDRAWAL] = problem(400, code)
    await confirmWithdrawal()
    expect(dialog()).toBeNull()
    expect(step()).toBe('2')
    expect(page.root.querySelector('#withdrawal-password-error')?.textContent).toContain(text)
    expect(passwordInput().getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(passwordInput())
    expect(calls).toEqual([WITHDRAWAL])
    expectKept()
  })

  it.each([
    [429, 'RATE_LIMITED', { 'Retry-After': '841' }, '약 15분 후에'],
    [429, 'RATE_LIMITED', {}, '잠시 후에'],
    [500, 'INTERNAL_ERROR', {}, '지워진 것은 없으니'],
    [404, 'RESOURCE_NOT_FOUND', {}, '지금은 탈퇴할 수 없어요. 잠시 뒤 다시 시도해 주세요'],
    [405, 'METHOD_NOT_ALLOWED', {}, '지금은 탈퇴할 수 없어요'],
  ])('%i %s %o는 안내만 하고 아무것도 지우지 않는다', async (status, code, headers, text) => {
    replies[WITHDRAWAL] = problem(status, code, headers)
    await confirmWithdrawal()
    const alert = page.root.querySelector('[role=alert]')!
    expect(alert.textContent).toContain(text)
    if (status === 429) expect(alert.textContent).toContain('로그인도 막힐 수')
    expect(document.activeElement).toBe(alert)
    expect(calls).toEqual([WITHDRAWAL])
    expectKept()
  })

  it.each([
    [1, '약 1분 후에'],
    [60, '약 1분 후에'],
    [61, '약 2분 후에'],
    [1e12, '잠시 후에'],
    [null, '잠시 후에'],
  ])('Retry-After %s초는 "%s"로 보여 준다', (seconds, text) => {
    expect(rateLimitText(seconds)).toContain(text)
  })

  it('refresh도 401이면 로그인 화면으로 보내고, 탈퇴한 것인지 몰라 기기 데이터는 남긴다', async () => {
    replies[WITHDRAWAL] = unauthorized
    replies['POST /auth/refresh'] = unauthorized
    await confirmWithdrawal()
    expect(router.currentRoute.value.query).toEqual({ redirect: '/account', session: 'expired' })
    expect(useAuthStore().user).toBeNull()
    expect(localStorage.getItem(DATA_A)).not.toBeNull()
    expect(unsubscribe).not.toHaveBeenCalled()
  })
})

describe('응답을 받지 못한 탈퇴', () => {
  it.each([
    ['연결 끊김', offline],
    ['502', problem(502, 'HTTP_502')],
    ['503', problem(503, 'HTTP_503')],
    ['504', problem(504, 'HTTP_504')],
    ['204가 아닌 성공', () => json({})],
  ])('%s: 계정이 있으면 아직이라고 알리고, 탈퇴를 다시 보내지 않고 확인만 다시 한다', async (_name, reply) => {
    replies[WITHDRAWAL] = reply
    await confirmWithdrawal()
    expect(calls).toEqual([WITHDRAWAL, 'GET /users/me'])
    expect(page.root.textContent).toContain('아직 탈퇴되지 않았어요')
    expect(page.root.textContent).toContain('처리하고 있을 수 있으니')
    expect(passwordInput()).toBeNull()
    expectKept()

    replies['GET /users/me'] = unauthorized
    replies['POST /auth/refresh'] = unauthorized
    button(page.root, '다시 확인하기').click()
    await wait()
    expect(count(WITHDRAWAL)).toBe(1)
    expectErased()
    expect(replaceDocument).toHaveBeenCalledWith(DONE_URL)
  })

  it('refresh까지 401이면 탈퇴된 것으로 보고 정리한다', async () => {
    replies[WITHDRAWAL] = offline
    replies['GET /users/me'] = unauthorized
    replies['POST /auth/refresh'] = unauthorized
    await confirmWithdrawal()
    expect(calls).toEqual([WITHDRAWAL, 'GET /users/me', 'POST /auth/refresh', 'UNSUBSCRIBE'])
    expectErased()
    expect(replaceDocument).toHaveBeenCalledWith(DONE_URL)
  })

  it.each([
    ['연결 끊김', offline],
    ['refresh 403', problem(403, 'CSRF_VALIDATION_FAILED')],
    ['refresh 503', problem(503, 'HTTP_503')],
  ])('확인도 실패하면(%s) 모른다고 알리고 데이터를 남기며, 돌아갔다 와도 먼저 확인하게 한다', async (_name, reply) => {
    replies[WITHDRAWAL] = offline
    replies['GET /users/me'] = unauthorized
    replies['POST /auth/refresh'] = reply
    await confirmWithdrawal()
    expect(page.root.textContent).toContain('탈퇴가 됐는지 확인하지 못했어요')
    expectKept()
    button(page.root, '').click()
    await wait()
    button(page.root, '회원 탈퇴').click()
    await wait()
    expect(button(page.root, '다시 확인하기').disabled).toBe(false)
    expect(passwordInput()).toBeNull()
  })

  it('응답이 오지 않으면 제한 시간 뒤 확인 중이라고 알리고, 끊은 요청은 refresh가 늦게 끝나도 다시 보내지 않는다', async () => {
    expect(WITHDRAWAL_LIMIT_MS).toBeGreaterThanOrEqual(30_000)
    let refreshed!: (response: Response) => void
    let checked!: (response: Response) => void
    replies[WITHDRAWAL] = unauthorized
    replies['POST /auth/refresh'] = () => new Promise((resolve) => (refreshed = resolve))
    replies['GET /users/me'] = () => new Promise((resolve) => (checked = resolve))
    await openSheet()
    const answered: number[] = []
    const realFetch = fetch
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const response = await realFetch(url, init)
      if (url.endsWith('/withdrawal')) answered.push(response.status)
      return response
    })
    vi.useFakeTimers()
    button(page.overlay, '탈퇴하기').click()
    await vi.advanceTimersByTimeAsync(WITHDRAWAL_LIMIT_MS)
    expect(dialog()!.textContent).toContain('탈퇴가 됐는지 확인하고 있어요')
    replies[WITHDRAWAL] = noContent
    refreshed(json({ accessToken: 'token-2', tokenType: 'Bearer', expiresIn: 900 }))
    await vi.advanceTimersByTimeAsync(0)
    expect(answered).toEqual([401])
    checked(json({ id: 'user-a' }))
    vi.useRealTimers()
    await wait()
    expect(page.root.textContent).toContain('아직 탈퇴되지 않았어요')
    expectKept()
  })

  it('결과를 모른 채 다른 화면에서 refresh까지 401이면 만료가 아니라 탈퇴로 보고 정리한다', async () => {
    replies[WITHDRAWAL] = offline
    await confirmWithdrawal()
    await router.push('/history')
    replies['GET /trips'] = unauthorized
    replies['POST /auth/refresh'] = unauthorized
    await apiRequest('/trips').catch(() => undefined)
    await wait()
    expectErased()
    expect(replaceDocument).toHaveBeenCalledWith(DONE_URL)
  })

  it('결과를 모르는 사이 다른 계정으로 로그인했으면 그 계정의 만료는 탈퇴로 보지 않는다', async () => {
    replies[WITHDRAWAL] = offline
    await confirmWithdrawal()
    useAuthStore().user = { id: 'user-b', loginId: 'b', nickname: 'B' }
    await router.push('/history')
    replies['GET /trips'] = unauthorized
    replies['POST /auth/refresh'] = unauthorized
    await apiRequest('/trips').catch(() => undefined)
    await wait()
    expect(localStorage.getItem(DATA_B)).not.toBeNull()
    expect(router.currentRoute.value.query.session).toBe('expired')
    expect(replaceDocument).not.toHaveBeenCalled()
  })
})

describe('다른 탭', () => {
  const signal = (userId: string | null) =>
    window.dispatchEvent(new StorageEvent('storage', { key: WITHDRAWN_SIGNAL_KEY, newValue: userId }))

  it('다른 탭에서 탈퇴하면 요청을 기다리지 않고 이 탭도 비우고, 지운 데이터를 다시 쓰지 않는다', async () => {
    installWithdrawalTabSync(router)
    const trips = useTripStore()
    trips.initialized = true
    trips.currentId = 't-1'
    await settle()
    useDraftStore().register(() => ({ memo: '작성 중' }))
    signal('user-a')
    await settle()
    expect(replaceDocument).toHaveBeenCalledWith(DONE_URL)
    await apiRequest('/trips').catch(() => undefined)
    window.dispatchEvent(new Event('pagehide'))
    await settle()
    expect(localStorage.getItem(DATA_A)).toBeNull()
    expect(localStorage.getItem(DATA_B)).not.toBeNull()
    expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()
    expect(useAuthStore().user).toBeNull()
  })

  it('다른 계정의 탈퇴 신호와 신호를 지우는 이벤트에는 움직이지 않는다', async () => {
    installWithdrawalTabSync(router)
    signal('user-c')
    signal(null)
    await settle()
    expect(useAuthStore().user?.id).toBe('user-a')
    expect(localStorage.getItem(DATA_A)).not.toBeNull()
    expect(replaceDocument).not.toHaveBeenCalled()
  })
})
