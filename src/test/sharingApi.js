import { createApp } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { vi } from 'vitest'
import { json, settle } from '@/test/mountPage'
import { problem } from '@/test/chatApi'

/** 여행 공유 계약을 흉내 내는 서버. 테스트에서만 쓴다. 토큰과 사람은 모두 지어낸 값이다. */

export const ME = { id: '5', loginId: 'minho01', nickname: '민호' }
export const OWNER = { userId: '3', nickname: '지수', loginIdMasked: 'ji***' }
export const MINE = { userId: '5', nickname: '민호', loginIdMasked: 'mi***' }

/** 이전 서버의 여행 응답(공유 필드 없음) */
export const legacyTrip = (id, over = {}) => ({
  id,
  name: `여행 ${id}`,
  regionId: null,
  startDate: '2020-01-01',
  endDate: '2099-01-03',
  budget: 100000,
  initialBudget: 100000,
  status: 'ONGOING',
  completedAt: null,
  version: 3,
  ...over,
})
/** 내가 초대받아 함께하는 여행 */
export const memberTrip = (id, over = {}) => legacyTrip(id, { myRole: 'EDITOR', owner: OWNER, memberCount: 3, ...over })
/** 내가 만든 여행 */
export const ownerTrip = (id, over = {}) => legacyTrip(id, { myRole: 'OWNER', owner: MINE, memberCount: 1, ...over })

export const expenseOf = (id, over = {}) => ({
  id,
  tripId: '11',
  tripPlaceId: null,
  placeName: null,
  merchantName: null,
  receiptId: null,
  category: 'food',
  amount: 12000,
  spentOn: '2020-01-01',
  memo: '',
  createdAt: '2020-01-01T00:00:00Z',
  updatedAt: '2020-01-01T00:00:00Z',
  version: 1,
  ...over,
})
export const userActor = (person) => ({ state: 'USER', ...person })

export const invitationOf = (id, over = {}) => ({
  id,
  status: 'PENDING',
  expiresAt: '2099-01-10T00:00:00Z',
  trip: { name: '제주', startDate: '2099-01-10', endDate: '2099-01-13' },
  inviter: { nickname: '지수' },
  ...over,
})
export const sentOf = (id, over = {}) => ({
  id,
  channel: 'USER',
  status: 'PENDING',
  invitee: { nickname: '서연', loginIdMasked: 'se***' },
  createdAt: '2099-01-03T00:00:00Z',
  expiresAt: '2099-01-10T00:00:00Z',
  ...over,
})

const budgetOf = (trip) => ({
  budget: trip.budget,
  initialBudget: trip.initialBudget,
  spent: 0,
  remaining: trip.budget,
  spentRate: 0,
  allocated: 0,
  unallocated: trip.budget,
  initialAllocated: null,
  initialPlanFrozenAt: null,
  places: [],
  commonCosts: ['transport', 'lodging', 'etc'].map((costType) => ({ costType, plannedCost: null, initialPlannedCost: null, spent: 0 })),
  version: trip.version,
})

export const server = {
  /** @type {any[]} */ trips: [],
  /** @type {Record<string, any[]>} */ expenses: {},
  /** @type {Record<string, any[]>} */ members: {},
  /** @type {Record<string, (request: any) => any>} "GET /경로"의 답을 바꾼다 */ routes: {},
  /** @type {{ call: string, body: any, key: string | null, version: string | null }[]} */ calls: [],
  signedIn: true,
  /** null이면 여행 공유 API가 없는 이전 서버 */ sharing: /** @type {'AVAILABLE' | 'UNAVAILABLE' | null} */ (null),
  /** @type {any[]} */ sent: [],
  /** @type {any[]} */ received: [],
}

/** @param {string} call */
export const callsOf = (call) => server.calls.filter((item) => item.call === call)

function reply(request) {
  const { call } = request
  if (server.routes[call]) return server.routes[call](request)
  if (call === 'POST /auth/refresh') {
    return server.signedIn ? json({ accessToken: 'access', tokenType: 'Bearer', expiresIn: 900 }) : problem(401, 'UNAUTHORIZED')
  }
  if (call === 'GET /users/me') return json(ME)
  if (call === 'GET /regions' || call === 'GET /attraction-types') return json([])
  if (call === 'GET /notifications') return json({ items: [], nextCursor: null, unreadCount: 0 })
  if (call === 'GET /trips') return json({ items: server.trips, totalPages: 1 })
  if (server.sharing) {
    if (call === 'GET /trip-sharing') return json({ status: server.sharing, maxMembers: 8, invitationValidDays: 7 })
    if (call === 'GET /invitations/received') return json({ items: server.received.filter((item) => item.status === 'PENDING') })
    const one = server.received.find((item) => call === `GET /invitations/${item.id}`)
    if (one) return json(one)
  }
  const [, method, tripId, rest = ''] = /^(\w+) \/trips\/([^/]+)(\/.*)?$/.exec(call) ?? []
  const trip = server.trips.find((item) => item.id === tripId)
  if (!trip) return problem(404, 'RESOURCE_NOT_FOUND')
  if (method === 'GET' && rest === '') return json(trip)
  if (method === 'GET' && rest === '/places') return json([])
  if (method === 'GET' && rest === '/budget') return json(budgetOf(trip))
  if (method === 'GET' && rest === '/expenses') return json({ items: server.expenses[tripId] ?? [], totalPages: 1 })
  if (method === 'GET' && rest === '/receipts') return json({ items: [], nextCursor: null })
  if (method === 'GET' && rest === '/members') {
    return json({ items: server.members[tripId] ?? [], maxMembers: 8, pendingInvitationCount: null })
  }
  if (server.sharing && method === 'GET' && rest === '/invitations') return json({ items: server.sent })
  return problem(404, 'RESOURCE_NOT_FOUND')
}

export function setUpServer() {
  Object.assign(server, { trips: [memberTrip('11'), ownerTrip('12')], expenses: {}, members: {}, routes: {}, calls: [], signedIn: true, sharing: null, sent: [], received: [] })
  localStorage.clear()
  sessionStorage.clear()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init = {}) => {
      const path = new URL(url, 'http://localhost').pathname.replace('/api/v1', '')
      const headers = new Headers(init.headers)
      const request = {
        call: `${init.method ?? 'GET'} ${path}`,
        body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
        key: headers.get('Idempotency-Key'),
        version: headers.get('If-Match'),
      }
      server.calls.push(request)
      return reply(request)
    }),
  )
}

/**
 * 앱과 모든 화면 파일을 미리 읽는다. `beforeAll`에서 넉넉한 제한으로 부른다.
 * 처음 읽는 시간이 첫 테스트의 제한에 들어가거나, 처음 여는 화면만 늦게 바뀌는 일을 막는다.
 */
export async function loadApp() {
  const [{ default: App }, { router }] = await Promise.all([import('@/app/App.vue'), import('@/app/router')])
  await Promise.all(router.getRoutes().map(({ components }) => typeof components?.default === 'function' && components.default()))
  return { App, router }
}

/** 실제 앱과 라우터를 띄운다. 로그인 상태는 `server.signedIn`이 정한다. */
export async function openApp(path) {
  const { App, router } = await loadApp()
  const pinia = createPinia()
  setActivePinia(pinia)
  const { installSessionExpiredHandler } = await import('@/app/sessionExpiry')
  installSessionExpiredHandler(router)
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp(App).use(pinia)
  await router.push(path)
  app.use(router).mount(root)
  await settle()
  return {
    root,
    router,
    text: () => root.textContent.replace(/\s+/g, ' '),
    has: (label) => [...root.querySelectorAll('button')].some((item) => item.textContent.includes(label)),
    async close() {
      // 늦게 끝난 요청이 이전 스토어를 다시 활성으로 만들지 않게 먼저 끝낸다.
      await settle()
      app.unmount()
      root.remove()
      // 다음 테스트의 첫 이동이 같은 주소로 여겨져 건너뛰지 않게 한다.
      server.signedIn = false
      setActivePinia(createPinia())
      await router.push('/login')
    },
  }
}
