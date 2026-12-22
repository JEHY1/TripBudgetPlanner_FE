import { json, settle } from '@/test/mountPage'
import { problem } from '@/test/chatApi'
import { open, root, server } from '@/test/costsPage'
import { openTab, savedPlace, serverBudget } from '@/test/performanceApi'
import { priceSources } from '@/test/transportApi'
import { useTripStore } from '@/domains/trip/stores/tripStore'

/** 계약(D47)의 담은 장소 요금 응답을 흉내 내는 테스트 자료. 테스트에서만 가져다 쓴다. */

export const FEES_PATH = 'GET /trips/t-1/place-fees'

/** @param {number | null} amount null이면 금액을 읽지 못한 안내다 */
export const feeInfo = (amount, over = {}) => ({
  text: amount === null ? '공연 별로 상이함' : amount ? `어른 ${amount}원` : '무료',
  priceState: amount === null ? 'UNKNOWN' : amount ? 'PAID' : 'FREE',
  sortAmount: amount,
  suggestions: amount === null ? [] : [{ label: '어른', amount }],
  suggestedAmount: amount,
  checkedAt: '2026-12-20T05:03:00Z',
  freshness: 'FRESH',
  ...over,
})
const UNCHECKED = { text: null, priceState: 'UNCHECKED', checkedAt: null, freshness: null }

/** 관광지 하나. 번호는 담은 장소 `tp-{번호}`와 관광지에 함께 쓴다. */
export const feeItem = (number, amount = 1_000, over = {}) => ({
  tripPlaceId: `tp-${number}`,
  attractionId: String(number),
  performanceId: null,
  name: `장소 ${number}`,
  startDate: null,
  endDate: null,
  availability: 'AVAILABLE',
  feeState: 'READY',
  fee: feeInfo(amount),
  ...over,
})
/** 아직 안내를 받지 못한 관광지 */
export const waitingItem = (number, feeState = 'PENDING') =>
  feeItem(number, null, { feeState, fee: feeInfo(null, UNCHECKED) })

export const placeFees = (items) => ({
  from: '2026-12-24',
  to: '2026-12-26',
  // 테스트가 기다리지 않게 서버의 1초 대신 0초를 준다.
  retryAfterSeconds: items.some((item) => item.feeState === 'PENDING') ? 0 : null,
  items,
})

/** 담은 장소를 서버와 스토어에 함께 둔다. */
export function savePlaces(places, budget = {}) {
  server.places = places
  server.budget = serverBudget(places, budget)
  useTripStore().workspaces[0].places = places
}
export const attractionPlace = (number, over = {}) =>
  savedPlace(null, { id: `tp-${number}`, attractionId: String(number), name: `장소 ${number}`, sortOrder: number, ...over })

/** `setUpCostsPage` 뒤의 `beforeEach`에서 부른다. `replies`의 답을 차례로 주고 마지막 답을 되풀이한다. */
export function servePlaceFees() {
  /** @type {any[]} 보낸 요청의 기간 */
  server.feeCalls = []
  serveReplies([placeFees([feeItem(1)])])
  savePlaces([attractionPlace(1)])
  Object.assign(server.routes, {
    'GET /price-sources': () => json({ ...priceSources(), placeFee: { status: 'AVAILABLE' } }),
    'GET /trips/t-1/places': () => json(server.places),
  })
  for (const number of [1, 2, 3]) {
    server.routes[`PUT /trips/t-1/places/tp-${number}/budget`] = ({ body, version }) => {
      if (version !== `"${server.budget.version}"`) return problem(412, 'VERSION_CONFLICT')
      server.places = server.places.map((place) => (place.id === `tp-${number}` ? { ...place, plannedCost: body.plannedCost } : place))
      server.budget = serverBudget(server.places, { version: server.budget.version + 1 })
      const saved = server.places.find((place) => place.id === `tp-${number}`)
      return json(saved, 200, { ETag: `"${server.budget.version}"` })
    }
  }
}

/** @param {(object | (() => any))[]} replies 응답 본문이나 응답을 만드는 함수 */
export function serveReplies(replies) {
  let turn = 0
  server.routes[FEES_PATH] = (query) => {
    server.feeCalls.push(Object.fromEntries(query))
    const reply = replies[Math.min(turn++, replies.length - 1)]
    return typeof reply === 'function' ? reply() : json(reply)
  }
}

export async function openFees() {
  await open()
  await openTab('입장료')
  await settle()
}
export const feeRows = () => [...root().querySelectorAll('.results li')]
export const feeNames = () => feeRows().map((row) => row.querySelector('h3').textContent.trim())
export const rowText = (index) => feeRows()[index].textContent.replace(/\s+/g, ' ')

/** 앱을 가리거나 다시 보이게 한다. @param {boolean} hidden */
export async function setHidden(hidden) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
  document.dispatchEvent(new Event('visibilitychange'))
  await settle()
}
