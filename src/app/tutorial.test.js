// @vitest-environment jsdom
/** 처음 로그인한 사용자의 홈과 튜토리얼: 시작 조건, 완료 기록, 꺼진 기능, 초대 뒤 시작, 다시 보기 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken } from '@/shared/api/client'
import { button, json, settle, type } from '@/test/mountPage'
import { problem } from '@/test/chatApi'
import { callsOf, loadApp, ME, memberTrip, openApp, ownerTrip, server, setUpServer } from '@/test/sharingApi'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useTutorialStore } from '@/domains/tutorial/stores/tutorialStore'
import { useToast } from '@/shared/composables/useToast'
import { tutorialSteps } from '@/pages/home/tutorial/steps'

const COMPLETE = 'PUT /users/me/tutorial-completion'
const noContent = () => new Response(null, { status: 204 })
const chatStatus = (over = {}) => ({ available: true, usage: { remaining: 10, limit: 10 }, quickQuestions: [], ...over })

let app
beforeAll(async () => {
  await Promise.all([loadApp(), import('@/pages/home/tutorial/TutorialOverlay.vue'), import('@/pages/home/tutorial/TutorialExample.vue')])
}, 60_000)
beforeEach(() => {
  setUpServer()
  Element.prototype.scrollTo = () => undefined
  useToast().message.value = null
  server.trips = []
  server.sharing = 'AVAILABLE'
  server.routes['GET /chat/status'] = () => json(chatStatus())
  server.routes[COMPLETE] = noContent
  signedInAs(false)
})
afterEach(async () => {
  await app?.close()
  app = undefined
  setAccessToken(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** `completed`가 undefined이면 필드가 없는 이전 서버다. */
function signedInAs(completed, user = ME) {
  server.routes['GET /users/me'] = () => json(completed === undefined ? user : { ...user, tutorialCompleted: completed })
}
const path = () => app.router.currentRoute.value.fullPath
const tour = () => document.querySelector('.tour .card')
const progress = () => tour()?.querySelector('.progress').textContent
const title = () => tour()?.querySelector('h2').textContent.trim()
async function open(address = '/') {
  app = await openApp(address)
  await settle()
}
async function press(label, root = tour()) {
  button(root, label).click()
  await settle()
}
/** 끝까지 넘기며 본 제목을 모은다. */
async function walk() {
  const titles = [title()]
  while (tour().textContent.includes('다음')) {
    await press('다음')
    titles.push(title())
  }
  return titles
}
/** 마침 버튼이 두 번 누름을 막는 시간을 넘긴다. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 420))

describe('여행이 없는 홈', () => {
  it('여행 만들기로 보내지 않고, 홈에서 여행을 만들 수 있다', async () => {
    signedInAs(true)
    await open()
    expect(path()).toBe('/')
    expect(app.text()).toContain('아직 여행이 없어요')
    await press('첫 여행 만들기', app.root)
    expect(path()).toBe('/trips/new')
  })

  it('여행이 있어야 하는 화면은 홈으로 돌려보내고, 홈에서 눌렀으면 이유를 알린다', async () => {
    signedInAs(true)
    await open('/report')
    expect(path()).toBe('/')
    expect(useToast().message.value).toBeNull()
    await app.router.push('/explore')
    expect(path()).toBe('/')
    expect(useToast().message.value).toBe('먼저 여행을 만들어 주세요.')
  })

  it('여행을 읽지 못했다가 다시 읽어 여행이 없으면 홈을 보여 준다', async () => {
    server.routes['GET /trips'] = () => problem(500, 'INTERNAL')
    await open()
    expect(app.text()).toContain('여행 정보를 불러오지 못했어요.')
    expect(tour()).toBeNull()
    delete server.routes['GET /trips']
    await press('다시 시도', app.root)
    expect(path()).toBe('/?tour=1')
    expect(app.text()).toContain('아직 여행이 없어요')
    expect(tour()).not.toBeNull()
  })

  it('작성하던 새 여행을 두고 나가려 하면 묻는다', async () => {
    signedInAs(true)
    await open()
    await press('첫 여행 만들기', app.root)
    type(app.root.querySelector('.name-field input'), '부산')
    await app.router.push('/')
    await settle()
    expect(path()).toBe('/trips/new')
    expect(app.root.querySelector('[role="dialog"]')).not.toBeNull()
  })
})

describe('시작 조건', () => {
  it.each([
    ['true', true],
    ['필드가 없는 이전 서버', undefined],
  ])('%s이면 띄우지 않고 완료도 보내지 않는다', async (_name, completed) => {
    signedInAs(completed)
    await open()
    expect(tour()).toBeNull()
    expect(path()).toBe('/')
    expect(callsOf(COMPLETE)).toHaveLength(0)
  })

  it('false이면 메인 화면에서 시작하고 뒤의 화면은 쓸 수 없다', async () => {
    await open()
    expect(progress()).toBe('1/8')
    expect(app.root.querySelector('.tab-layout').hasAttribute('inert')).toBe(true)
    expect(tour().contains(document.activeElement)).toBe(true)
    expect(app.text()).toContain('예시 여행을 만들면 이렇게 보여요')
  })

  it('새로 가입하고 로그인하면 메인 화면에서 시작한다', async () => {
    server.signedIn = false
    server.routes['POST /auth/register'] = () => json(ME, 201)
    server.routes['POST /auth/login'] = () =>
      json({ accessToken: 'access', tokenType: 'Bearer', expiresIn: 900, user: { ...ME, tutorialCompleted: false } })
    await open('/register')
    type(app.root.querySelector('[name="loginId"]'), 'minho01')
    type(app.root.querySelector('[name="password"]'), 'password-1')
    type(app.root.querySelector('[name="nickname"]'), '민호')
    app.root.querySelector('form').dispatchEvent(new Event('submit'))
    await settle()
    await settle()
    expect(path()).toBe('/?tour=1')
    expect(progress()).toBe('1/8')
  })

  it('다른 화면으로 들어왔으면 메인 화면에 올 때까지 기다린다', async () => {
    await open('/account')
    expect(tour()).toBeNull()
    await app.router.push('/')
    await settle()
    expect(tour()).not.toBeNull()
  })

  it('시트가 떠 있으면 닫힌 뒤에 시작한다', async () => {
    await open('/?sheet=trips')
    expect(tour()).toBeNull()
    await app.router.replace('/')
    await settle()
    expect(tour()).not.toBeNull()
  })

  it('초대로 참여한 뒤 안내가 사라지면 그 여행의 홈에서 시작한다', async () => {
    const received = { id: '501', status: 'PENDING', expiresAt: '2099-01-10T00:00:00Z', trip: { name: '제주', startDate: '2099-01-10', endDate: '2099-01-13' }, inviter: { nickname: '지수' } }
    server.received = [received]
    server.routes['POST /invitations/501/accept'] = () => {
      server.trips = [memberTrip('31', { name: '제주' })]
      return json({ tripId: '31', alreadyMember: false, trip: server.trips[0] })
    }
    await open('/invitations/501')
    expect(tour()).toBeNull()
    await press('참여하기', app.root)
    expect(useToast().message.value).toContain('참여했어요')
    expect(tour()).toBeNull()
    useToast().message.value = null
    await settle()
    expect(progress()).toBe('1/8')
    expect((await walk()).at(-1)).toBe('함께하는 사람')
    expect(app.root.querySelector('.example')).toBeNull()
  })
})

describe('진행과 완료 기록', () => {
  it('끝까지 보고 둘러보면 한 번 남기고 홈에 머문다', async () => {
    await open()
    expect(await walk()).toEqual([
      '여행 만들기', '예산과 하루 권장액 예시', '장소 담기 예시', '소비 기록과 영수증', '알림', '리포트', '여행 도우미', '함께하기 예시',
    ])
    expect(progress()).toBe('8/8')
    await pause()
    await press('둘러보기')
    expect(tour()).toBeNull()
    expect(path()).toBe('/')
    expect(callsOf(COMPLETE)).toHaveLength(1)
    expect(useAuthStore().user.tutorialCompleted).toBe(true)
    expect(app.root.querySelector('.tab-layout').hasAttribute('inert')).toBe(false)
    expect(app.root.querySelector('.example')).toBeNull()
    expect(document.activeElement.textContent).toBe('첫 여행 만들기')
  })

  it('첫 여행 만들기로 마치면 여행 만들기를 연다', async () => {
    await open()
    await walk()
    await press('첫 여행 만들기') // 바뀌자마자 눌린 것은 두 번 누름으로 보고 버린다
    expect(tour()).not.toBeNull()
    await pause()
    await press('첫 여행 만들기')
    expect(path()).toBe('/trips/new')
    expect(callsOf(COMPLETE)).toHaveLength(1)
  })

  it('이전으로 돌아갈 수 있다', async () => {
    await open()
    expect(tour().textContent).not.toContain('이전')
    await press('다음')
    await press('이전')
    expect(progress()).toBe('1/8')
    expect(tour().contains(document.activeElement)).toBe(true)
  })

  it.each([
    ['건너뛰기 버튼', () => press('건너뛰기')],
    ['Esc', async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await settle() }],
    ['뒤로 가기', async () => { app.router.back(); await settle() }],
  ])('%s로 닫으면 남기고 다시 뜨지 않는다', async (_name, close) => {
    await open()
    await close()
    expect(tour()).toBeNull()
    expect(path()).toBe('/')
    expect(callsOf(COMPLETE)).toHaveLength(1)
    await app.router.push('/account')
    await app.router.push('/')
    await settle()
    expect(tour()).toBeNull()
  })

  it('남기지 못해도 막지 않고, 새로고침해도 이 탭에서는 다시 뜨지 않으며 한 번 더 보낸다', async () => {
    server.routes[COMPLETE] = () => problem(500, 'INTERNAL')
    await open()
    await press('건너뛰기')
    expect(tour()).toBeNull()
    await app.close()
    server.signedIn = true
    server.routes[COMPLETE] = noContent
    await open()
    expect(tour()).toBeNull()
    expect(callsOf(COMPLETE)).toHaveLength(2)
    expect(useAuthStore().user.tutorialCompleted).toBe(true)
  })

  it('튜토리얼 중에는 완료 기록 말고 아무것도 저장하지 않는다', async () => {
    await open()
    await walk()
    await pause()
    await press('둘러보기')
    const writes = server.calls.map(({ call }) => call).filter((call) => !call.startsWith('GET ') && call !== 'POST /auth/refresh')
    expect(writes).toEqual([COMPLETE])
  })

  it('다른 화면으로 옮겨 가면 건너뛴 것으로 남기지 않고 다음에 다시 보여 준다', async () => {
    await open()
    await app.router.push('/notifications')
    await settle()
    expect(tour()).toBeNull()
    expect(callsOf(COMPLETE)).toHaveLength(0)
    await app.router.push('/')
    await settle()
    expect(tour()).not.toBeNull()
  })

  it('다른 계정으로 로그인하면 앞 사람이 닫은 것과 섞이지 않는다', async () => {
    server.routes[COMPLETE] = () => problem(500, 'INTERNAL')
    await open()
    await press('건너뛰기')
    const auth = useAuthStore()
    const tutorial = useTutorialStore()
    expect(tutorial.shouldAutoStart).toBe(false)
    auth.user = { id: '9', loginId: 'other', nickname: '다른 사람', tutorialCompleted: false }
    expect(tutorial.shouldAutoStart).toBe(true)
    auth.user = { ...ME, tutorialCompleted: false }
    expect(tutorial.shouldAutoStart).toBe(false)
  })

  it('앞 사람의 늦은 완료 응답은 다음 사람의 상태를 바꾸지 않는다', async () => {
    let answer = (/** @type {Response} */ _response) => undefined
    server.routes[COMPLETE] = () => new Promise((resolve) => (answer = resolve))
    await open()
    await press('건너뛰기')
    const auth = useAuthStore()
    auth.user = { id: '9', loginId: 'other', nickname: '다른 사람', tutorialCompleted: false }
    answer(noContent())
    await settle()
    expect(auth.user.tutorialCompleted).toBe(false)
  })
})

describe('꺼진 기능과 없는 항목', () => {
  it.each([
    ['여행 도우미가 쉬고 있으면', () => (server.routes['GET /chat/status'] = () => json(chatStatus({ available: false }))), '여행 도우미'],
    ['여행 도우미가 503이면', () => (server.routes['GET /chat/status'] = () => problem(503, 'CHAT_UNAVAILABLE')), '여행 도우미'],
    ['함께하기가 꺼져 있으면', () => (server.sharing = 'UNAVAILABLE'), '함께하기'],
    ['함께하기가 없는 서버면', () => (server.sharing = null), '함께하기'],
  ])('%s 그 단계를 빼고 수를 맞춘다', async (_name, turnOff, missing) => {
    turnOff()
    await open()
    expect(progress()).toBe('1/7')
    const titles = await walk()
    expect(titles).toHaveLength(7)
    expect(titles.join()).not.toContain(missing)
    expect(progress()).toBe('7/7')
    expect(tour().textContent).toContain('둘러보기')
  })

  it('기능 확인이 늦으면 기다리다 빼고 시작한다', async () => {
    server.routes['GET /chat/status'] = () => new Promise(() => undefined)
    await open()
    expect(tour()).toBeNull()
    await vi.waitFor(() => expect(progress()).toBe('1/7'), 4000)
  })

  it('보는 중에 항목이 사라지면 멈추지 않고 다음으로 간다', async () => {
    await open()
    document.querySelector('[data-tour="notifications"]').remove()
    for (let count = 0; count < 4; count++) await press('다음')
    expect(title()).toBe('리포트')
    expect(progress()).toBe('5/7')
  })
})

describe('다시 보기', () => {
  it('이미 본 사용자도 계정에서 다시 보고, 완료를 또 보내지 않는다', async () => {
    signedInAs(true)
    server.trips = [ownerTrip('12')]
    await open('/account')
    await press('튜토리얼 다시 보기', app.root)
    await settle()
    expect(progress()).toBe('1/8')
    expect(app.root.querySelector('.example')).toBeNull()
    expect((await walk()).join()).not.toContain('예시')
    expect(tour().textContent).toContain('새 여행 만들기')
    await pause()
    await press('둘러보기')
    expect(path()).toBe('/')
    expect(callsOf(COMPLETE)).toHaveLength(0)
  })
})

describe('길이', () => {
  // 화면의 한글을 읽는 속도를 1분에 500자로, 단계마다 항목을 보고 누르는 시간을 2초로 어림한다.
  const seconds = (steps) => steps.reduce((sum, { title: heading, text }) => sum + ((heading.length + text.length) / 500) * 60 + 2, 0)

  it.each([true, false])('8단계, 단계마다 두 문장 이하, 1분 안팎이다 (여행 있음: %s)', (hasTrip) => {
    const steps = tutorialSteps({ hasTrip, canInvite: true, chat: true, sharing: true })
    expect(steps).toHaveLength(8)
    for (const { text } of steps) expect(text.match(/[.?!](\s|$)/g).length).toBeLessThanOrEqual(2)
    expect(seconds(steps)).toBeGreaterThan(45)
    expect(seconds(steps)).toBeLessThan(75)
  })
})
