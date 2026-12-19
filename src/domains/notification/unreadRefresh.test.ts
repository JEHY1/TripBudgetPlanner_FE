// @vitest-environment jsdom
/** 계약 D37: 예산 알림은 저장 응답 뒤 비동기로 생긴다. 저장이 성공하면 잠시 후 안 읽은 수만 다시 읽는다. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import type { BudgetSummaryDto } from '@/domains/budget/api'
import type { Expense } from '@/domains/expense/types'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { setAccessToken } from '@/shared/api/client'
import { json, usePinia } from '@/test/mountPage'
import { UNREAD_REFRESH_DELAYS_MS, useNotificationStore } from './stores/notificationStore'

const [FIRST, SECOND] = UNREAD_REFRESH_DELAYS_MS
const USER = { id: 'user-a', loginId: 'a', nickname: 'A' }
const EXPENSE: Expense = {
  id: 'e-1',
  tripId: 't-1',
  tripPlaceId: null,
  placeName: null,
  category: 'food',
  amount: 90000,
  spentOn: '2026-12-20',
  memo: '',
  merchantName: null,
  receiptId: null,
  createdAt: '2026-12-20T00:00:00Z',
  updatedAt: '2026-12-20T00:00:00Z',
  version: 1,
}
const INPUT = { tripPlaceId: null, category: 'food' as const, amount: 90000, spentOn: '2026-12-20', memo: null }
const BUDGET = { budget: 100000, commonCosts: { transport: null, lodging: null, etc: null } }

/** 저장 요청의 응답 */
let saveReply: () => Response
let saveFails: boolean
/** `GET /notifications` 응답. 기본은 서버의 현재 안 읽은 수 */
let feedReply: (url: string) => Response | Promise<Response>
let serverUnread: number
let feedUrls: string[]

const feed = (unreadCount: number, ids: string[] = [], nextCursor: string | null = null) =>
  json({ items: ids.map((id) => notification(id)), nextCursor, unreadCount })

function notification(id: string, readAt: string | null = null) {
  return { id, type: 'BUDGET_EXCEEDED', tripId: 't-1', reportId: null, title: id, body: '', createdAt: '2026-12-20T00:00:00Z', readAt }
}

/** 응답 시점을 테스트가 정하는 요청 */
function deferred() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>((done) => (resolve = done))
  return { promise, resolve }
}

function budgetSummary(): BudgetSummaryDto {
  return {
    budget: 100000,
    initialBudget: 100000,
    spent: 90000,
    remaining: 10000,
    spentRate: 0.9,
    allocated: 0,
    unallocated: 100000,
    initialAllocated: null,
    initialPlanFrozenAt: null,
    places: [],
    commonCosts: (['transport', 'lodging', 'etc'] as const).map((costType) => ({ costType, plannedCost: null, initialPlannedCost: null, spent: 0 })),
    version: 2,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  usePinia()
  localStorage.clear()
  saveReply = () => json(EXPENSE, 201)
  saveFails = false
  serverUnread = 0
  feedUrls = []
  feedReply = () => feed(serverUnread)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url.includes('/notifications')) {
        if (init.method === 'PATCH') return json(notification('n-1', '2026-12-20T01:00:00Z'))
        feedUrls.push(url)
        return feedReply(url)
      }
      if (init.method === 'POST' || init.method === 'PATCH' || init.method === 'PUT') {
        return saveFails ? json({ code: 'VALIDATION_ERROR' }, 400) : saveReply()
      }
      return json({ code: 'RESOURCE_NOT_FOUND' }, 404)
    }),
  )
  useAuthStore().user = USER
  setAccessToken('token')
  openTrip()
})

afterEach(() => {
  useNotificationStore().reset()
  setAccessToken(null)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function openTrip(pendingLocalExpenses: unknown[] = []) {
  const trips = useTripStore()
  trips.setOwner(USER.id)
  trips.workspaces = [
    {
      trip: { id: 't-1', name: '경주', status: 'ONGOING', startDate: '2026-12-19', endDate: '2026-12-21', budget: 100000, version: 1 },
      places: [],
      removedPlaces: [],
      expenses: [EXPENSE],
      expensesError: null,
      pendingLocalExpenses,
      budget: null,
      budgetError: null,
    },
  ] as unknown as typeof trips.workspaces
  trips.currentId = 't-1'
}

const SAVES: Array<[string, () => Promise<unknown>]> = [
  ['지출 저장', () => useTripStore().createExpense(INPUT, 'key-1')],
  ['지출 수정', () => useTripStore().updateExpense('e-1', { amount: 95000 })],
  [
    '예산 변경',
    () => {
      saveReply = () => json(budgetSummary(), 200, { ETag: '"2"' })
      return useTripStore().saveBudget(BUDGET)
    },
  ],
]

describe('저장 뒤 안 읽은 수 다시 읽기', () => {
  it.each([...SAVES, ['영수증 확정', async () => useTripStore().applyExpense(EXPENSE)] as (typeof SAVES)[number]])(
    '%s: 저장은 기다리지 않고 끝나고, 정해진 두 번만 개수를 읽는다',
    async (_name, save) => {
      await save()
      expect(feedUrls).toHaveLength(0)
      serverUnread = 1
      await vi.advanceTimersByTimeAsync(FIRST - 1)
      expect(feedUrls).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(1)
      expect(feedUrls).toHaveLength(1)
      expect(feedUrls[0]).toContain('limit=1&unreadOnly=true')
      expect(useNotificationStore().unreadCount).toBe(1)
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(feedUrls).toHaveLength(2)
    },
  )

  it('이 기기에만 있던 지출을 서버로 옮겨도 한 번으로 합쳐 다시 읽는다', async () => {
    const local = (key: string) => ({ expense: EXPENSE, request: INPUT, idempotencyKey: key, lastError: null })
    openTrip([local('k-1'), local('k-2')])
    await useTripStore().retryLocalExpenseMigration()
    expect(useTripStore().current.pendingLocalExpenses).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(feedUrls).toHaveLength(2)
  })

  it.each(SAVES)('%s에 실패하면 다시 읽지 않는다', async (_name, save) => {
    saveFails = true
    await expect(save()).rejects.toMatchObject({ status: 400 })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(feedUrls).toHaveLength(0)
  })

  it('연달아 저장하면 마지막 저장을 기준으로 합친다', async () => {
    const trips = useTripStore()
    await trips.createExpense(INPUT, 'key-1')
    await vi.advanceTimersByTimeAsync(FIRST - 500)
    await trips.createExpense(INPUT, 'key-2')
    await vi.advanceTimersByTimeAsync(FIRST - 1)
    expect(feedUrls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(feedUrls).toHaveLength(2)
  })

  it('서버가 늦게 만든 알림은 두 번째에 반영하고, 첫 요청이 실패해도 저장과 화면은 그대로다', async () => {
    const store = useNotificationStore()
    feedReply = () => json({ code: 'INTERNAL' }, 500)
    await expect(useTripStore().createExpense(INPUT, 'key-1')).resolves.toMatchObject({ id: 'e-1' })
    await vi.advanceTimersByTimeAsync(FIRST)
    expect(store.unreadCount).toBe(0)
    expect(store.error).toBeNull()
    feedReply = () => feed(1)
    await vi.advanceTimersByTimeAsync(SECOND - FIRST)
    expect(store.unreadCount).toBe(1)
  })

  it('배포 전 백엔드처럼 알림이 생기지 않으면 개수는 그대로다', async () => {
    useNotificationStore().unreadCount = 3
    serverUnread = 3
    await useTripStore().createExpense(INPUT, 'key-1')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(useNotificationStore().unreadCount).toBe(3)
  })
})

describe('로그아웃·계정 변경', () => {
  it('로그아웃하면 예약을 취소한다', async () => {
    await useTripStore().createExpense(INPUT, 'key-1')
    useAuthStore().clearSession()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(feedUrls).toHaveLength(0)
  })

  it('다른 계정으로 바뀐 뒤 도착한 응답은 버린다', async () => {
    const late = deferred()
    feedReply = () => late.promise
    await useTripStore().createExpense(INPUT, 'key-1')
    await vi.advanceTimersByTimeAsync(FIRST)
    vi.stubGlobal('fetch', vi.fn(async () => json({ accessToken: 'b', tokenType: 'Bearer', expiresIn: 900, user: { ...USER, id: 'user-b' } })))
    await useAuthStore().login('b', 'pw')
    late.resolve(feed(7))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(useNotificationStore().unreadCount).toBe(0)
  })

  it('로그아웃한 뒤 끝난 영수증 확정은 예약하지 않는다', async () => {
    useAuthStore().clearSession()
    useTripStore().applyExpense(EXPENSE)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(feedUrls).toHaveLength(0)
  })
})

describe('늦은 응답과 읽음 처리', () => {
  it('먼저 보낸 요청이 늦게 와도 나중 요청의 개수를 덮지 않는다', async () => {
    const store = useNotificationStore()
    const late = deferred()
    feedReply = () => late.promise
    const first = store.refreshUnreadCount()
    feedReply = () => feed(2)
    await store.refreshUnreadCount()
    late.resolve(feed(1))
    await first
    expect(store.unreadCount).toBe(2)
  })

  it('읽음 처리 전에 보낸 요청이 늦게 와도 되돌리지 않고 다시 읽어 맞춘다', async () => {
    const store = useNotificationStore()
    feedReply = () => feed(2, ['n-1', 'n-2'])
    await store.loadFirst()
    const late = deferred()
    feedReply = () => late.promise
    const refresh = store.refreshUnreadCount()
    await store.markRead('n-1')
    expect(store.unreadCount).toBe(1)
    feedReply = () => feed(1)
    late.resolve(feed(2))
    await refresh
    expect(store.unreadCount).toBe(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(store.unreadCount).toBe(1)
    expect(feedUrls).toHaveLength(3)
  })

  it('읽음 처리 도중 온 응답으로 개수를 두 번 줄이지 않는다', async () => {
    const store = useNotificationStore()
    feedReply = () => feed(2, ['n-1', 'n-2'])
    await store.loadFirst()
    const patch = deferred()
    const normal = fetch
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit = {}) => (init.method === 'PATCH' ? patch.promise : normal(url, init))))
    const reading = store.markRead('n-1')
    feedReply = () => feed(1) // 서버는 이미 읽음을 반영했다.
    await store.refreshUnreadCount()
    expect(store.unreadCount).toBe(2)
    patch.resolve(json(notification('n-1', '2026-12-20T01:00:00Z')))
    await reading
    expect(store.unreadCount).toBe(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(store.unreadCount).toBe(1)
  })

  it('다음 페이지까지 연 알림함의 목록·커서·읽음 상태는 그대로 두고 개수만 바꾼다', async () => {
    const store = useNotificationStore()
    feedReply = (url) => (url.includes('cursor=') ? feed(3, ['n-3', 'n-4'], 'c-2') : feed(4, ['n-1', 'n-2'], 'c-1'))
    await store.loadFirst()
    await store.markRead('n-1')
    await store.loadMore()
    const before = JSON.stringify(store.items)
    feedReply = () => feed(4, ['n-9'])
    await useTripStore().createExpense(INPUT, 'key-1')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(JSON.stringify(store.items)).toBe(before)
    expect(store.nextCursor).toBe('c-2')
    expect(store.loading).toBe(false)
    expect(store.unreadCount).toBe(4)
  })
})
