// @vitest-environment jsdom
/** 초대 링크: 토큰을 다루는 규칙, 받은 사람의 참여, 만든 사람의 링크 만들기 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken } from '@/shared/api/client'
import { button, json, settle, type } from '@/test/mountPage'
import { problem } from '@/test/chatApi'
import { callsOf, loadApp, ME, memberTrip, openApp, ownerTrip, server, setUpServer } from '@/test/sharingApi'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useWithdrawalStore } from '@/domains/auth/stores/withdrawalStore'
import { captureInviteToken, clearInviteToken, inviteLink, keepInviteToken, readInviteToken } from '@/domains/sharing/inviteToken'
import { useToast } from '@/shared/composables/useToast'
import * as navigation from '@/shared/utils/navigation'

/** 지어낸 토큰(43자) */
const TOKEN = 'test-token-'.padEnd(43, 'a')
const OTHER = 'test-token-'.padEnd(43, 'b')
const preview = 'POST /invitation-links/preview'
const accept = 'POST /invitation-links/accept'
const pendingLink = (over = {}) => ({
  status: 'PENDING',
  expiresAt: '2099-01-10T00:00:00Z',
  trip: { name: '제주', startDate: '2099-01-10', endDate: '2099-01-13' },
  inviter: { nickname: '지수' },
  ...over,
})

let app
let logged
beforeAll(loadApp, 60_000)
beforeEach(() => {
  setUpServer()
  Element.prototype.scrollIntoView = () => undefined
  Element.prototype.scrollTo = () => undefined
  useToast().message.value = null
  clearInviteToken()
  server.sharing = 'AVAILABLE'
  server.trips = [ownerTrip('12')]
  server.routes['POST /auth/login'] = () => {
    server.signedIn = true
    return json({ accessToken: 'access', tokenType: 'Bearer', expiresIn: 900, user: ME })
  }
  server.routes[preview] = () => json(pendingLink())
  server.routes[accept] = () => {
    server.trips = [ownerTrip('12'), memberTrip('31', { name: '제주' })]
    return json({ tripId: '31', alreadyMember: false, trip: server.trips[1] })
  }
  logged = []
  for (const kind of ['log', 'info', 'warn', 'error', 'debug']) {
    vi.spyOn(console, kind).mockImplementation((...args) => void logged.push(args.map(String).join(' ')))
  }
})
afterEach(async () => {
  expect(logged.join('\n')).not.toContain(TOKEN)
  await app?.close()
  app = undefined
  setAccessToken(null)
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete navigator.share
  delete navigator.clipboard
})
const path = () => app.router.currentRoute.value.fullPath
const dialog = () => app.root.querySelector('[role="dialog"]')
async function press(label, root = app.root) {
  button(root, label).click()
  await settle()
}

/** 링크를 눌러 앱을 처음 여는 것과 같게, 라우터가 움직이기 전에 토큰을 옮긴다. */
async function openLink(token = TOKEN) {
  window.history.pushState(null, '', `/invite#t=${token}`)
  captureInviteToken()
  return openApp('/invite')
}

describe('토큰을 주소에서 옮기기', () => {
  it('sessionStorage로 옮기고 주소와 localStorage에는 남기지 않는다', () => {
    window.history.pushState(null, '', `/invite#t=${TOKEN}`)
    captureInviteToken()
    expect(window.location.href).toBe(`${window.location.origin}/invite`)
    expect(Object.values({ ...sessionStorage })).toEqual([TOKEN])
    expect(JSON.stringify({ ...localStorage })).not.toContain(TOKEN)
  })

  it('잘린 링크는 묻지 않고, 앞서 연 다른 초대도 보여 주지 않는다', () => {
    keepInviteToken(OTHER)
    window.history.pushState(null, '', '/invite#t=short')
    captureInviteToken()
    expect(window.location.hash).toBe('')
    expect(readInviteToken()).toBe('')
  })

  it('다른 화면의 #은 건드리지 않는다', () => {
    window.history.pushState(null, '', '/login#t=keep')
    captureInviteToken()
    expect(window.location.hash).toBe('#t=keep')
  })

  it('저장소를 쓸 수 없어도 이 화면에서는 이어서 쓴다', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    keepInviteToken(TOKEN)
    expect(readInviteToken()).toBe(TOKEN)
  })

  it('링크는 지금 화면의 주소로 만든다', () => {
    expect(inviteLink(TOKEN)).toBe(`${window.location.origin}/invite#t=${TOKEN}`)
  })
})

describe('로그인하지 않은 사람', () => {
  beforeEach(() => {
    server.signedIn = false
  })

  it('세션 복원이 401이어도 토큰을 지우지 않고 초대를 보여 준다', async () => {
    app = await openLink()
    expect(callsOf('POST /auth/refresh').length).toBeGreaterThan(0)
    expect(path()).toBe('/invite')
    expect(readInviteToken()).toBe(TOKEN)
    expect(callsOf(preview)[0].body).toEqual({ token: TOKEN })
    expect(app.text()).toContain('지수 님이 초대했어요')
    expect(app.text()).toContain('영수증 사진')
    expect(app.root.innerHTML).not.toContain(TOKEN)
  })

  it('가입하고 로그인한 뒤 돌아와, 계정을 보고 직접 눌러야 참여한다', async () => {
    app = await openLink()
    await press('가입하고 참여')
    expect(path()).toBe('/register?redirect=/invite')
    server.routes['POST /auth/register'] = () => json(ME, 201)
    const [id, nickname, password] = ['loginId', 'nickname', 'password'].map((name) => app.root.querySelector(`input[name="${name}"]`))
    type(id, 'minho01')
    type(nickname, '민호')
    type(password, 'test-password')
    app.root.querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }))
    await settle()
    await settle()
    expect(path()).toBe('/invite')
    expect(app.text()).toContain('민호 (minho01) 계정으로 참여합니다')
    expect(callsOf(accept)).toHaveLength(0)
    await press('참여하기')
    expect(callsOf(accept)).toHaveLength(1)
    expect(callsOf(accept)[0]).toMatchObject({ body: { token: TOKEN }, key: expect.any(String) })
    expect(path()).toBe('/')
    expect(readInviteToken()).toBe('')
    expect(JSON.stringify({ ...sessionStorage })).not.toContain(TOKEN)
    expect(useToast().message.value).toBe('‘제주’ 여행에 참여했어요.')
  })

  it('토큰 없이 열면 링크를 다시 열라고 알린다', async () => {
    app = await openApp('/invite')
    expect(app.text()).toContain('초대 링크를 다시 열어 주세요')
    expect(callsOf(preview)).toHaveLength(0)
  })
})

describe('로그인한 사람', () => {
  it('이미 함께하는 여행이면 그렇게 알리고 연다', async () => {
    server.routes[accept] = () => json({ tripId: '12', alreadyMember: true, trip: server.trips[0] })
    app = await openLink()
    await press('참여하기')
    expect(useToast().message.value).toBe('이미 함께하는 여행이에요.')
    expect(path()).toBe('/')
  })

  it('다른 계정으로 바꾸면 로그아웃하되 이 초대는 이어 간다', async () => {
    const opened = vi.spyOn(navigation, 'replaceDocument').mockImplementation(() => undefined)
    server.routes['POST /auth/logout'] = () => new Response(null, { status: 204 })
    app = await openLink()
    await press('다른 계정으로 참여')
    expect(useAuthStore().user).toBeNull()
    expect(opened).toHaveBeenCalledWith('/login?redirect=/invite')
    expect(readInviteToken()).toBe(TOKEN)
    expect(callsOf(accept)).toHaveLength(0)
  })

  it('그냥 로그아웃하면 토큰을 지운다', async () => {
    server.routes['POST /auth/logout'] = () => new Response(null, { status: 204 })
    app = await openLink()
    await useAuthStore().logout()
    expect(readInviteToken()).toBe('')
  })

  it('비밀번호를 바꾸거나 탈퇴해 세션이 끝나도 토큰을 지운다', async () => {
    server.routes['PATCH /users/me/password'] = () => new Response(null, { status: 204 })
    app = await openLink()
    await useAuthStore().changePassword('old-password', 'new-password')
    expect(readInviteToken()).toBe('')
    await useAuthStore().login('minho01', 'new-password')
    keepInviteToken(TOKEN)
    useWithdrawalStore().forget(ME.id)
    expect(readInviteToken()).toBe('')
  })

  it('쓰던 세션이 만료되면 토큰을 지운다', async () => {
    app = await openLink()
    server.signedIn = false
    server.routes[accept] = () => problem(401, 'UNAUTHORIZED')
    await press('참여하기')
    expect(path()).toContain('/login?redirect=/invite')
    expect(readInviteToken()).toBe('')
  })

  it.each([
    [409, 'INVITATION_ALREADY_USED', '이미 사용한 초대 링크예요'],
    [410, 'INVITATION_EXPIRED', '초대 기간이 지났어요'],
    [410, 'INVITATION_CANCELLED', '취소된 초대예요'],
    [404, 'INVITATION_NOT_FOUND', '초대를 찾을 수 없어요'],
  ])('누르는 사이 끝난 링크(%i %s)는 이유를 보여 주고 토큰을 지운다', async (status, code, text) => {
    server.routes[accept] = () => problem(status, code)
    app = await openLink()
    await press('참여하기')
    expect(app.text()).toContain(text)
    expect(app.has('참여하기')).toBe(false)
    expect(readInviteToken()).toBe('')
  })

  it.each([
    [409, 'TRIP_MEMBER_LIMIT', '8명까지'],
    [503, 'TRIP_SHARING_UNAVAILABLE', '지금은 함께하기를 사용할 수 없어요'],
  ])('나중에 다시 할 수 있는 거절(%i %s)은 토큰을 남긴다', async (status, code, text) => {
    server.routes[accept] = () => problem(status, code)
    app = await openLink()
    await press('참여하기')
    expect(app.root.querySelector('[role="alert"]').textContent).toContain(text)
    expect(readInviteToken()).toBe(TOKEN)
  })
})

describe('미리보기', () => {
  const used = () => json(pendingLink({ status: 'ACCEPTED', trip: null, inviter: null }))

  it('내가 쓴 링크를 다시 열면 그 여행으로 갈 수 있다', async () => {
    server.trips.push(memberTrip('31', { name: '제주' }))
    server.routes[preview] = used
    server.routes[accept] = () => json({ tripId: '31', alreadyMember: true, trip: server.trips[1] })
    app = await openLink()
    expect(app.text()).toContain('이미 함께하는 여행이에요')
    expect(path()).toBe('/invite')
    expect(readInviteToken()).toBe('')
    await press('여행 열기')
    expect(path()).toBe('/')
    expect(app.text()).toContain('제주')
  })

  it('다른 사람이 쓴 링크면 그렇게 알린다', async () => {
    server.routes[preview] = used
    server.routes[accept] = () => problem(409, 'INVITATION_ALREADY_USED')
    app = await openLink()
    expect(app.text()).toContain('이미 사용한 초대 링크예요')
    expect(app.has('여행 열기')).toBe(false)
    expect(readInviteToken()).toBe('')
  })

  it('로그인하지 않았으면 이미 쓴 링크라도 로그인한 뒤 확인할 수 있게 토큰을 남긴다', async () => {
    server.signedIn = false
    server.routes[preview] = used
    app = await openLink()
    expect(app.text()).toContain('이미 사용한 초대 링크예요')
    expect(callsOf(accept)).toHaveLength(0)
    await press('로그인하고 확인')
    expect(path()).toBe('/login?redirect=/invite')
    expect(readInviteToken()).toBe(TOKEN)
  })

  it.each([
    ['CANCELLED', '취소된 초대예요'],
    ['EXPIRED', '초대 기간이 지났어요'],
  ])('%s면 이유를 보여 준다', async (status, text) => {
    server.routes[preview] = () => json(pendingLink({ status, trip: null, inviter: null }))
    app = await openLink()
    expect(app.text()).toContain(text)
  })

  it('잠시 막혔으면 기다릴 시간을 알리고 다시 시도한다', async () => {
    server.routes[preview] = () => json({ code: 'RATE_LIMITED' }, 429, { 'Retry-After': '40' })
    app = await openLink()
    expect(app.text()).toContain('40초 뒤에 다시')
    server.routes[preview] = () => json(pendingLink())
    await press('다시 시도')
    expect(app.text()).toContain('지수 님이 초대했어요')
  })

  it('열린 탭에서 다른 링크를 열면 새 초대를 읽는다', async () => {
    app = await openLink()
    window.history.pushState(window.history.state, '', `/invite#t=${OTHER}`)
    captureInviteToken()
    await settle()
    expect(callsOf(preview).at(-1).body).toEqual({ token: OTHER })
  })
})

describe('링크 만들기', () => {
  const create = 'POST /trips/12/invitation-links'
  beforeEach(() => {
    server.routes[create] = () =>
      json({ id: '72', channel: 'LINK', status: 'PENDING', token: TOKEN, createdAt: '2099-01-03T00:00:00Z', expiresAt: '2099-01-10T00:00:00Z' }, 201)
  })
  async function createLink() {
    app = await openApp('/trips/12/members')
    await press('초대 링크 만들기')
    const text = dialog().textContent
    for (const notice of ['한 명만', '7일', '다시 볼 수 없어요', '영수증 사진']) expect(text).toContain(notice)
    const make = button(dialog(), '링크 만들기')
    make.click()
    make.click()
    await settle()
  }

  it('한 번만 만들고, 복사하며, 화면에 링크를 글자로 보여 주지 않는다', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    await createLink()
    expect(callsOf(create)).toHaveLength(1)
    expect(app.has('공유하기')).toBe(false)
    await press('링크 복사')
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/invite#t=${TOKEN}`)
    expect(dialog().textContent).toContain('링크를 복사했어요')
    expect(app.root.innerHTML).not.toContain(TOKEN)
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain(TOKEN)
    app.root.querySelector('.close').click()
    await settle()
    expect(dialog()).toBeNull()
    expect(app.root.querySelector('.invitations').textContent).toContain('초대 링크')
  })

  it('공유 창을 닫은 것은 오류가 아니고, 보내지 않고 닫으면 한 번 더 묻는다', async () => {
    const share = vi.fn(async () => { throw new DOMException('', 'AbortError') })
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    await createLink()
    await press('공유하기')
    expect(share.mock.calls[0][0].url).toContain('/invite#t=')
    expect(dialog().querySelector('[role="alert"]')).toBeNull()
    app.root.querySelector('.close').click()
    await settle()
    expect(dialog().getAttribute('aria-label')).toBe('링크를 아직 보내지 않았어요')
    await press('링크 보내러 돌아가기')
    expect(app.has('공유하기')).toBe(true)
  })

  it('복사하지 못하면 알린다', async () => {
    await createLink()
    await press('링크 복사')
    expect(dialog().querySelector('[role="alert"]').textContent).toContain('링크를 복사하지 못했어요')
    expect(document.querySelector('textarea[readonly]')).toBeNull()
  })
})
