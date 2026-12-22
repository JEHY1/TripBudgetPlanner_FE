import { json, settle } from '@/test/mountPage'
import { problem } from '@/test/chatApi'
import { click, open, overlay, root, server } from '@/test/costsPage'
import { budgetSummary, priceSources } from '@/test/transportApi'

/** 계약(D46)의 공연 응답을 흉내 내는 테스트 자료. 테스트에서만 가져다 쓴다. */

export const PERFORMANCE_CREDIT = '공연정보 출처: 한국문화정보원(한눈에보는문화정보)'
export const placesPath = 'POST /trips/t-1/places'
export const costPath = 'PUT /trips/t-1/places/tp-1/budget'

/** @param {string} id @param {Record<string, unknown>} [over] */
export const performance = (id, over = {}) => ({
  id,
  name: `공연 ${id}`,
  venueName: '작은극장',
  regionId: '39',
  sigunguName: '제주시',
  genreName: '연극',
  startDate: '2026-12-20',
  endDate: '2026-12-31',
  priceState: 'PAID',
  sortAmount: 20_000,
  ...over,
})

/** @param {any[]} items @param {Record<string, unknown>} [over] */
export const performancePage = (items, over = {}) => ({
  items,
  page: 0,
  size: 20,
  totalElements: items.length,
  totalPages: items.length ? 1 : 0,
  unknownCount: 0,
  uncheckedCount: 0,
  collectedThrough: '2027-03-24',
  collectedAt: '2026-12-22T00:00:00Z',
  coverage: 'PARTIAL',
  ...over,
})

/** @param {string} id @param {Record<string, unknown>} [fee] @param {Record<string, unknown>} [over] */
export function performanceDetail(id, fee = {}, over = {}) {
  const { priceState: _state, sortAmount: _amount, ...info } = performance(id)
  return {
    ...info,
    status: 'AVAILABLE',
    fee: {
      text: '전석 20,000원',
      priceState: 'PAID',
      sortAmount: 20_000,
      suggestions: [{ label: '전석', amount: 20_000 }],
      suggestedAmount: 20_000,
      checkedAt: '2026-12-22T00:00:00Z',
      freshness: 'FRESH',
      ...fee,
    },
    linkUrl: 'http://ticket.example.com/1',
    ...over,
  }
}

/** @param {string | null} performanceId @param {Record<string, unknown>} [over] */
export const savedPlace = (performanceId, over = {}) => ({
  id: 'tp-1',
  attractionId: null,
  performanceId,
  name: `공연 ${performanceId}`,
  address: '작은극장',
  imageUrl: null,
  plannedCost: null,
  visitedOn: null,
  sortOrder: 0,
  removedAt: null,
  ...over,
})

/** 서버의 예산에 장소 행을 두고 그 비용만큼 배정한다. */
export function serverBudget(places, { unallocated = 1_000_000, version = 1 } = {}) {
  const planned = places.reduce((sum, place) => sum + (place.plannedCost ?? 0), 0)
  const budget = unallocated === null ? null : planned + unallocated
  return {
    ...budgetSummary({ transport: null, unallocated, version }),
    budget,
    initialBudget: budget,
    remaining: budget,
    allocated: planned,
    places: places.map((place) => ({
      tripPlaceId: place.id,
      name: place.name,
      plannedCost: place.plannedCost,
      initialPlannedCost: null,
      includedInInitialPlan: false,
      spent: 0,
    })),
  }
}

/** `setUpCostsPage` 뒤의 `beforeEach`에서 부른다. 공연을 담고 비용을 정하는 서버를 흉내 낸다. */
export function servePerformances() {
  /** @type {any[]} */
  server.places = []
  /** @type {Record<string, string>[]} 보낸 찾기의 조건 */
  server.searches = []
  server.budget = serverBudget([])
  const etag = () => ({ ETag: `"${server.budget.version}"` })
  Object.assign(server.routes, {
    'GET /price-sources': () => json({ ...priceSources(), performance: { status: 'AVAILABLE' } }),
    'GET /performances': (query) => {
      server.searches.push(Object.fromEntries(query))
      return json(performancePage([performance('7')]))
    },
    'GET /performances/7': () => json(performanceDetail('7')),
    'GET /trips/t-1/places': () => json(server.places),
    [placesPath]: ({ body }) => {
      server.places = [savedPlace(body.performanceId)]
      server.budget = serverBudget(server.places, { version: server.budget.version + 1 })
      return json(server.places[0], 201, etag())
    },
    [costPath]: ({ body, version }) => {
      if (version !== `"${server.budget.version}"`) return problem(412, 'VERSION_CONFLICT')
      server.places = [{ ...server.places[0], plannedCost: body.plannedCost }]
      server.budget = serverBudget(server.places, { version: server.budget.version + 1 })
      return json(server.places[0], 200, etag())
    },
  })
}

export const sentTo = (call) => server.sent.filter((request) => request.call === call)

export async function openTab(name = '공연') {
  const tab = [...root().querySelectorAll('[role="tab"]')].find((item) => item.textContent.trim() === name)
  if (!tab) throw new Error(`탭을 찾을 수 없음: ${name}`)
  tab.click()
  await settle()
}
/** 공연 탭에서 첫 공연의 상세를 연다. */
export async function openPerformance() {
  await open()
  await openTab()
  await click(root().querySelector('.results'), '공연 7')
}
export const amountInput = () => overlay().querySelector('input[inputmode="numeric"]')
