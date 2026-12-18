// @vitest-environment jsdom
/** 계약 D27: 로그아웃·비밀번호 변경·refresh 재사용으로 끝난 세션의 액세스 토큰은 바로 401이다. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installSessionExpiredHandler } from './sessionExpiry'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { DRAFT_STORAGE_KEY, useDraftStore } from '@/domains/auth/stores/draftStore'
import { PUSH_SUBSCRIPTION_ID_KEY } from '@/domains/notification/stores/webPushStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { apiRequest, configureSessionExpiredHandler, setAccessToken } from '@/shared/api/client'
import { createTestRouter, json, settle, usePinia } from '@/test/mountPage'

const router = createTestRouter()
/** 서버가 아직 받아 주는 액세스 토큰 */
let validTokens: Set<string>
/** refresh 쿠키의 세션이 살아 있는지 */
let sessionAlive: boolean
let calls: string[]

const unauthorized = () => json({ code: 'UNAUTHORIZED' }, 401)
const noContent = () => new Response(null, { status: 204 })

beforeEach(async () => {
  usePinia()
  localStorage.clear()
  sessionStorage.clear()
  calls = []
  validTokens = new Set(['token-1'])
  sessionAlive = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const path = url.replace(/^.*\/api\/v1/, '')
      calls.push(`${init.method} ${path}`)
      if (path === '/auth/refresh') {
        if (!sessionAlive) return unauthorized()
        validTokens = new Set(['token-2'])
        return json({ accessToken: 'token-2', tokenType: 'Bearer', expiresIn: 900 })
      }
      const bearer = new Headers(init.headers).get('Authorization')?.replace('Bearer ', '') ?? ''
      if (!validTokens.has(bearer)) return unauthorized()
      if (path === '/auth/logout' || path === '/users/me/password') {
        sessionAlive = false
        validTokens.clear()
        return noContent()
      }
      return init.method === 'DELETE' ? noContent() : json({ ok: true })
    }),
  )
  useAuthStore().user = { id: 'user-a', loginId: 'a', nickname: 'A' }
  setAccessToken('token-1')
  const trips = useTripStore()
  trips.workspaces = [{ trip: { id: 't-1', name: '내 여행' } }] as unknown as typeof trips.workspaces
  installSessionExpiredHandler(router)
  await router.push('/account')
})

afterEach(() => {
  setAccessToken(null)
  configureSessionExpiredHandler(() => undefined)
  vi.unstubAllGlobals()
})

/** 만료 안내(`session=expired`)로 보내지 않았고 화면 상태는 비었다. */
async function expectQuietlySignedOut() {
  await settle()
  expect(router.currentRoute.value.fullPath).toBe('/account')
  expect(useAuthStore().user).toBeNull()
  expect(useTripStore().workspaces).toHaveLength(0)
  expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()
}

describe('직접 로그아웃', () => {
  it('401이면 refresh를 한 번 하고 새 토큰으로 다시 로그아웃한다', async () => {
    validTokens.clear()
    await useAuthStore().logout()
    expect(calls).toEqual(['POST /auth/logout', 'POST /auth/refresh', 'POST /auth/logout'])
    expect(sessionAlive).toBe(false)
    await expectQuietlySignedOut()
  })

  it('refresh도 401이면 이미 끝난 세션으로 보고 만료 안내 없이 마친다', async () => {
    validTokens.clear()
    sessionAlive = false
    await expect(useAuthStore().logout()).resolves.toBeUndefined()
    expect(calls).toEqual(['POST /auth/logout', 'POST /auth/refresh'])
    await expectQuietlySignedOut()
  })

  it('웹 푸시 구독을 토큰이 끊기기 전에 먼저 지운다', async () => {
    localStorage.setItem(PUSH_SUBSCRIPTION_ID_KEY, '77')
    await useAuthStore().logout()
    expect(calls).toEqual(['DELETE /users/me/push-subscriptions/77', 'POST /auth/logout'])
    await expectQuietlySignedOut()
  })

  it('웹 푸시 해제가 끝난 세션의 401을 받아도 만료 안내를 띄우거나 작성 내용을 남기지 않는다', async () => {
    localStorage.setItem(PUSH_SUBSCRIPTION_ID_KEY, '77')
    useDraftStore().register(() => ({ memo: '남으면 안 되는 내용' }))
    validTokens.clear()
    sessionAlive = false
    await useAuthStore().logout()
    expect(calls[0]).toBe('DELETE /users/me/push-subscriptions/77')
    await expectQuietlySignedOut()
  })

  it('로그아웃 뒤 늦게 도착한 다른 요청의 401에도 만료 안내를 띄우지 않는다', async () => {
    const late = apiRequest('/trips').catch(() => undefined)
    validTokens.clear()
    sessionAlive = false
    useAuthStore().clearSession()
    await late
    await expectQuietlySignedOut()
  })
})

describe('비밀번호 변경', () => {
  it('204 뒤에는 추가 요청 없이 상태를 비우고 만료 안내를 띄우지 않는다', async () => {
    useDraftStore().register(() => ({ memo: '남으면 안 되는 내용' }))
    await useAuthStore().changePassword('old', 'new-password')
    await settle()
    expect(calls).toEqual(['PATCH /users/me/password'])
    await expectQuietlySignedOut()
  })
})

describe('이전 토큰과 refresh 회전', () => {
  it('배포 전 토큰이 401이면 refresh 한 번으로 이어진다', async () => {
    validTokens.clear()
    await expect(apiRequest('/trips')).resolves.toEqual({ ok: true })
    expect(calls).toEqual(['GET /trips', 'POST /auth/refresh', 'GET /trips'])
    expect(useAuthStore().user).not.toBeNull()
  })

  it('동시에 401을 받아도 refresh는 탭 간 잠금 안에서 한 번만 보낸다', async () => {
    const request = vi.fn((_name: string, run: () => Promise<unknown>) => run())
    vi.stubGlobal('navigator', { locks: { request } })
    validTokens.clear()
    await Promise.all([apiRequest('/trips'), apiRequest('/regions'), apiRequest('/notifications')])
    expect(calls.filter((call) => call === 'POST /auth/refresh')).toHaveLength(1)
    expect(request).toHaveBeenCalledOnce()
    expect(request.mock.calls[0][0]).toBe('enjoytrip-auth-refresh')
  })

  it('로그아웃과 화면 재확인의 refresh도 같은 요청을 함께 쓴다', async () => {
    validTokens.clear()
    await Promise.all([useAuthStore().revalidate(), apiRequest('/trips')])
    expect(calls.filter((call) => call === 'POST /auth/refresh')).toHaveLength(1)
  })

  it('세션이 정말 끝났으면 만료 안내와 함께 로그인 화면으로 보낸다', async () => {
    validTokens.clear()
    sessionAlive = false
    await expect(apiRequest('/trips')).rejects.toMatchObject({ status: 401 })
    await settle()
    expect(router.currentRoute.value.query).toEqual({ redirect: '/account', session: 'expired' })
  })
})
