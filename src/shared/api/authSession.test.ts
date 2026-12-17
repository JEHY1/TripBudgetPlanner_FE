import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { apiRequest, configureSessionExpiredHandler, setAccessToken } from './client'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'

const refreshed = () =>
  new Response(JSON.stringify({ accessToken: 'refreshed-access-token', tokenType: 'Bearer', expiresIn: 900 }), {
    headers: { 'Content-Type': 'application/json' },
  })

let reasons: string[] = []

beforeEach(() => {
  reasons = []
  configureSessionExpiredHandler((reason) => reasons.push(reason))
})

afterEach(() => {
  setAccessToken(null)
  configureSessionExpiredHandler(() => undefined)
  vi.unstubAllGlobals()
})

describe('401 세션 처리', () => {
  it('refresh 후 재요청도 401이면 세션을 종료한다', async () => {
    setAccessToken('expired-access-token')
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/auth/refresh') ? refreshed() : new Response(null, { status: 401 }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiRequest('/trips')).rejects.toMatchObject({ status: 401 })
    expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/trips'))).toHaveLength(2)
    expect(reasons).toEqual(['expired'])
  })

  it('재시도를 끈 요청의 401은 세션 만료를 일으키지 않는다', async () => {
    setAccessToken('access-token')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 401 })))

    await expect(
      apiRequest('/auth/logout', { method: 'POST', retryUnauthorized: false }),
    ).rejects.toMatchObject({ status: 401 })
    expect(reasons).toEqual([])
  })

  it('재요청 사이 다른 요청이 새 토큰을 받았으면 그 세션은 유지한다', async () => {
    setAccessToken('expired-access-token')
    let tripRequests = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/auth/refresh')) return refreshed()
        tripRequests += 1
        if (tripRequests === 2) setAccessToken('newer-access-token')
        return new Response(null, { status: 401 })
      }),
    )

    await expect(apiRequest('/trips')).rejects.toMatchObject({ status: 401 })
    expect(tripRequests).toBe(2)
    expect(reasons).toEqual([])
  })
})

describe('사용자별 상태 초기화', () => {
  it('세션 종료나 사용자 변경 시 여행·알림 상태를 비운다', () => {
    setActivePinia(createPinia())
    const auth = useAuthStore()
    const trips = useTripStore()
    const notifications = useNotificationStore()
    const workspace = { trip: { id: 'trip-a', name: 'Private trip A' } } as unknown as (typeof trips.workspaces)[number]

    trips.setOwner('user-a')
    trips.workspaces.push(workspace)
    notifications.unreadCount = 3
    auth.user = { id: 'user-a', loginId: 'a', nickname: 'A' }
    auth.clearSession()

    expect(auth.user).toBeNull()
    expect(trips.workspaces).toHaveLength(0)
    expect(notifications.unreadCount).toBe(0)

    trips.setOwner('user-a')
    trips.workspaces.push(workspace)
    trips.setOwner('user-b')
    expect(trips.workspaces).toHaveLength(0)
  })
})
