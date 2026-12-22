import { afterEach, beforeEach, vi } from 'vitest'
import CostsPage from '@/pages/costs/CostsPage.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, type, usePinia } from '@/test/mountPage'
import { problem, tripWorkspace } from '@/test/chatApi'
import { budgetSummary, fareOption, priceSources, transportFares, transportNode } from '@/test/transportApi'

const NOW = new Date('2026-12-22T03:00:00Z')
/** 테스트마다 바꿔 쓰는 가짜 서버의 상태 */
export const server = {
  /** @type {Record<string, (input: any) => any>} "GET /경로"마다 답을 만드는 함수 */
  routes: {},
  /** @type {any} 서버의 예산 */
  budget: null,
  /** @type {any} */
  trip: null,
  /** @type {any[]} 본문이 있는 요청(더하기, 담기, 예상 비용) */
  sent: [],
  /** @type {any} 지금 화면의 라우터 */
  router: null,
  /** @type {any[]} 보낸 운임 조회의 조건 */
  fareCalls: [],
}
let page

export const addPath = 'POST /trips/t-1/budget/transport-additions'

/** 서버처럼 교통비에 더하고 버전을 올린다. */
export function addOnServer(items) {
  const added = items.reduce((sum, item) => sum + item.amount, 0)
  const row = server.budget.commonCosts[0]
  server.budget = budgetSummary({
    transport: (row.plannedCost ?? 0) + added,
    unallocated: server.budget.unallocated === null ? null : server.budget.unallocated - added,
    version: server.budget.version + 1,
  })
  return json({ addedAmount: added, items, budget: server.budget }, 200, { ETag: `"${server.budget.version}"` })
}

/** 테스트 파일마다 한 번 불러 가짜 서버와 로그인한 사용자를 준비한다. */
export function setUpCostsPage() {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW })
    usePinia()
    localStorage.clear()
    sessionStorage.clear()
    server.sent = []
    server.fareCalls = []
    server.budget = budgetSummary()
    server.trip = tripWorkspace('t-1', { startDate: '2026-12-24', endDate: '2026-12-26' })
    server.routes = {
      'GET /price-sources': () => json(priceSources()),
      'GET /transport-nodes': (query) => json([transportNode(query.get('mode'), query.get('keyword'))]),
      'GET /transport-fares': (query) => {
        const [mode] = query.get('originId').split('-')
        return json(transportFares(mode, [fareOption(mode === 'TRAIN' ? 'KTX' : '우등', mode === 'TRAIN' ? 54_400 : 40_000)]))
      },
      'GET /trips/t-1/budget': () => json(server.budget, 200, { ETag: `"${server.budget.version}"` }),
      'GET /trips/t-1': () => json({ ...server.trip.trip, version: server.budget.version }),
      'GET /trips/t-1/places': () => json([]),
      'GET /trips/t-1/expenses': () => json({ items: [], totalPages: 1 }),
      'GET /notifications/unread-count': () => json({ unreadCount: 0 }),
      [addPath]: ({ body }) => addOnServer(body.items),
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, init) => {
        const { pathname, searchParams } = new URL(url)
        const path = pathname.replace('/api/v1', '')
        const call = `${init.method} ${path}`
        if (path === '/transport-fares') server.fareCalls.push(Object.fromEntries(searchParams))
        if (init.body) {
          const headers = new Headers(init.headers)
          const request = { call, body: JSON.parse(init.body), key: headers.get('Idempotency-Key'), version: headers.get('If-Match') }
          server.sent.push(request)
          return server.routes[call](request)
        }
        return server.routes[call] ? server.routes[call](searchParams) : problem(404, 'RESOURCE_NOT_FOUND')
      }),
    )
    useAuthStore().user = { id: 'user-a', loginId: 'a', nickname: 'A' }
    setAccessToken('token')
    const store = useTripStore()
    store.setOwner('user-a')
    store.workspaces = [server.trip]
    store.currentId = 't-1'
  })

  afterEach(() => {
    page?.unmount()
    page = undefined
    setAccessToken(null)
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
}

export async function open() {
  server.router = createTestRouter({ costs: CostsPage })
  page = await mountPages(server.router, '/costs')
}
/** 화면을 떠난다. */
export const leave = () => page.unmount()
export const root = () => page.root
export const overlay = () => page.overlay
export const text = () => root().textContent.replace(/\s+/g, ' ')
export const sheetText = () => overlay().textContent.replace(/\s+/g, ' ')
export const leg = (name) => [...root().querySelectorAll('section.leg')].find((item) => item.textContent.includes(name))
export const fareNames = (name) => [...leg(name).querySelectorAll('.row .head b:first-child')].map((item) => item.textContent)

export async function click(place, label) {
  button(place, label).click()
  await settle()
}
/** 입력을 멈춘 뒤 검색하기까지의 시간을 보낸다. */
export const waitSearch = async () => {
  await new Promise((resolve) => setTimeout(resolve, 320))
  await settle()
}
export async function chooseNode(mode, end, name) {
  const group = root().querySelector(`[role="group"][aria-label="${mode}"]`)
  await click(group, end)
  const input = overlay().querySelector('input[type="search"]')
  type(input, name)
  await settle()
  // 입력이 멈추기를 기다리지 않고 바로 찾는다.
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
  await settle()
  await click(overlay(), name)
}
export async function chooseRoute(mode) {
  await chooseNode(mode, '출발', '서울')
  await chooseNode(mode, '도착', '부산')
}
export async function pickFare(name, index = 0) {
  leg(name).querySelectorAll('input[type="radio"]')[index].click()
  await settle()
}
export async function enterAmount(digits) {
  const keys = [...overlay().querySelectorAll('.keypad button')]
  for (const digit of digits) keys.find((key) => key.textContent.trim() === digit).click()
  await settle()
  await click(overlay(), '이 금액으로 하기')
}
export async function oneWay() {
  root().querySelector('input[value="one-way"]').click()
  await settle()
}
/** 편도 기차를 조회해 고른다. */
export async function pickTrain() {
  await oneWay()
  await chooseRoute('기차')
  await click(root(), '기준 운임 조회')
  await pickFare('가는 편')
}
