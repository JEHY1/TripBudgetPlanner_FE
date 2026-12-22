// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NotificationsPage from './NotificationsPage.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { resolvePushOpenTarget } from '@/domains/notification/pushOpen'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, usePinia } from '@/test/mountPage'

const USER = { id: 'user-a', loginId: 'a', nickname: 'A' }
/** 저장 직후 만든 알림(계약 D37): 리포트가 없어 reportId가 null이다. */
const TARGETS: Array<[string, string]> = [
  ['BUDGET_80_PERCENT', '/budget'],
  ['BUDGET_EXCEEDED', '/budget'],
  ['DAILY_TARGET_EXCEEDED', '/report'],
]
const router = createTestRouter({ notifications: NotificationsPage })
let items: unknown[]
let page: Awaited<ReturnType<typeof mountPages>> | null

const alertOf = (type: string) => ({
  id: '501', type, tripId: '12', reportId: null, title: '예산 알림', body: '', createdAt: '2026-12-20T00:00:00Z', readAt: null,
})

beforeEach(async () => {
  usePinia()
  page = null
  items = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) =>
      // 여행 공유가 없는 이전 서버
      url.includes('/trip-sharing')
        ? json({ code: 'RESOURCE_NOT_FOUND' }, 404)
        : init.method === 'PATCH'
        ? json({ ...(items[0] as object), readAt: '2026-12-20T01:00:00Z' })
        : json({ items, nextCursor: null, unreadCount: items.length }),
    ),
  )
  useAuthStore().user = USER
  setAccessToken('token')
  const trips = useTripStore()
  trips.setOwner(USER.id)
  trips.workspaces = ['11', '12'].map((id) => ({ trip: { id, name: id } })) as unknown as typeof trips.workspaces
  trips.currentId = '11'
  vi.spyOn(trips, 'initialize').mockResolvedValue()
  vi.spyOn(trips, 'selectTrip').mockImplementation(async (id) => void (trips.currentId = id))
  await router.push('/')
})

afterEach(() => {
  page?.unmount()
  setAccessToken(null)
  vi.unstubAllGlobals()
})

describe('빈 알림함', () => {
  it('23시에 오는 것은 소비 리포트뿐임을 구분해 적고, 예산 알림의 시점은 약속하지 않는다', async () => {
    page = await mountPages(router, '/notifications')
    const text = page.root.querySelector('.state')!.textContent!
    expect(text).toContain('매일 23시에 정리하는 소비 리포트와, 예산이 얼마 남지 않았거나 넘었을 때 보내는 알림')
    expect(text).not.toMatch(/바로|즉시/)
  })

  it('보는 동안 개수가 늘면 알림이 없다고 하지 않고, 누르면 목록을 불러온다', async () => {
    page = await mountPages(router, '/notifications')
    items = [alertOf('BUDGET_EXCEEDED')]
    await useNotificationStore().refreshUnreadCount()
    await settle()
    expect(page.root.textContent).not.toContain('아직 알림이 없어요')
    button(page.root, '알림 보기').click()
    await settle()
    expect(page.root.querySelectorAll('.item')).toHaveLength(1)
  })
})

describe('reportId가 null인 알림', () => {
  it.each(TARGETS)('알림함에서 %s를 누르면 그 여행의 %s를 연다', async (type, path) => {
    items = [alertOf(type)]
    page = await mountPages(router, '/notifications')
    page.root.querySelector<HTMLButtonElement>('.item')!.click()
    await settle()
    expect(useTripStore().currentId).toBe('12')
    expect(router.currentRoute.value.path).toBe(path)
    expect(useNotificationStore().unreadCount).toBe(0)
  })

  it.each(TARGETS)('웹 푸시로 %s를 눌러도 그 여행의 %s를 연다', async (type, path) => {
    items = [alertOf(type)]
    await expect(resolvePushOpenTarget({ notificationId: '501', type, tripId: '12' }, USER.id)).resolves.toBe(path)
    expect(useTripStore().currentId).toBe('12')
  })
})
