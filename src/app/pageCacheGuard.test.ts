// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installPageCacheGuard, SESSION_CHECK_CLASS } from './pageCacheGuard'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useDraftStore } from '@/domains/auth/stores/draftStore'
import { keepInviteToken, readInviteToken } from '@/domains/sharing/inviteToken'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { setAccessToken } from '@/shared/api/client'
import { createTestRouter, json, settle, usePinia } from '@/test/mountPage'

const USER_A = { id: 'user-a', loginId: 'a', nickname: 'A' }
const USER_B = { id: 'user-b', loginId: 'b', nickname: 'B' }
const router = createTestRouter()
const location = { replace: vi.fn(), reload: vi.fn() }
installPageCacheGuard(router, location)

let serverUser: typeof USER_A | null
let offline: boolean
const calls: string[] = []

/** bfcache에 들어갔다가 뒤로 가기로 돌아온다. */
function leaveAndReturn(persisted: boolean) {
  for (const kind of ['pagehide', 'pageshow']) {
    window.dispatchEvent(Object.assign(new Event(kind), { persisted }))
  }
}
const hidden = () => document.documentElement.classList.contains(SESSION_CHECK_CLASS)

beforeEach(async () => {
  usePinia()
  calls.length = 0
  offline = false
  serverUser = USER_A
  location.replace.mockClear()
  location.reload.mockClear()
  document.documentElement.className = ''
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url)
      if (offline) throw new TypeError('offline')
      if (!url.endsWith('/auth/refresh')) return json(serverUser)
      return serverUser
        ? json({ accessToken: 'fresh', tokenType: 'Bearer', expiresIn: 900 })
        : json({ code: 'UNAUTHORIZED' }, 401)
    }),
  )
  useAuthStore().user = USER_A
  setAccessToken('still-valid-token')
  const trips = useTripStore()
  trips.workspaces = [
    { trip: { id: 't-1', name: '이전 사용자의 여행' } },
  ] as unknown as typeof trips.workspaces
  await router.push('/history')
})

afterEach(() => {
  setAccessToken(null)
  vi.unstubAllGlobals()
})

describe('뒤로 가기로 되살아난 화면(bfcache)', () => {
  it('화면이 그대로 살아나면 떠날 때 보관한 작성 내용을 버린다', async () => {
    const drafts = useDraftStore()
    drafts.register(() => ({ memo: '점심' }))
    drafts.capture(USER_A.id, '/record')
    leaveAndReturn(true)
    await settle()
    expect(drafts.draft).toBeNull()
  })

  it('들어갈 때 화면을 가리고, 같은 사용자면 확인한 뒤 다시 보여 준다', async () => {
    window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }))
    expect(hidden()).toBe(true)
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(hidden()).toBe(true)
    await settle()
    expect(hidden()).toBe(false)
    expect(useTripStore().workspaces).toHaveLength(1)
    expect(location.replace).not.toHaveBeenCalled()
  })

  it('로그아웃했으면 가린 채로 상태를 비우고 로그인 화면을 새로 연다', async () => {
    serverUser = null
    leaveAndReturn(true)
    await settle()
    expect(hidden()).toBe(true)
    expect(useAuthStore().user).toBeNull()
    expect(useTripStore().workspaces).toHaveLength(0)
    expect(location.replace).toHaveBeenCalledWith('/login')
  })

  it('다른 사용자로 로그인돼 있으면 상태를 비우고 앱을 새로 연다', async () => {
    serverUser = USER_B
    leaveAndReturn(true)
    await settle()
    expect(hidden()).toBe(true)
    expect(useTripStore().workspaces).toHaveLength(0)
    expect(location.reload).toHaveBeenCalledOnce()
  })

  it('세션을 확인하지 못하면 이전 화면을 보여 주지 않고 앱을 새로 연다', async () => {
    offline = true
    leaveAndReturn(true)
    await settle()
    expect(hidden()).toBe(true)
    expect(useTripStore().workspaces).toHaveLength(0)
    expect(location.reload).toHaveBeenCalledOnce()
  })

  it('로그인하지 않고 연 초대 화면은 가리지 않고, 로그인 화면으로 보내거나 토큰을 지우지 않는다', async () => {
    useAuthStore().user = null
    serverUser = null
    keepInviteToken('test-token')
    await router.push('/invite')
    leaveAndReturn(true)
    await settle()
    expect(hidden()).toBe(false)
    expect(location.replace).not.toHaveBeenCalled()
    expect(readInviteToken()).toBe('test-token')
  })

  it('로그인한 채 연 초대 화면에서 세션이 끝났으면 토큰도 지운다', async () => {
    serverUser = null
    keepInviteToken('test-token')
    await router.push('/invite')
    leaveAndReturn(true)
    await settle()
    expect(location.replace).toHaveBeenCalledWith('/login')
    expect(readInviteToken()).toBe('')
  })

  it('bfcache가 아니거나 로그인 화면이면 확인하지 않는다', async () => {
    leaveAndReturn(false)
    await router.push('/login')
    leaveAndReturn(true)
    await settle()
    expect(hidden()).toBe(false)
    expect(calls).toEqual([])
  })
})
