/** 계약(D44, D45)의 교통비 응답을 흉내 내는 테스트 자료. 테스트에서만 가져다 쓴다. */

const LINKS = {
  EXPRESS_BUS: [{ name: '고속버스통합예매', url: 'https://www.kobus.co.kr' }],
  INTERCITY_BUS: [{ name: '버스타고', url: 'https://www.bustago.or.kr' }],
  TRAIN: [{ name: '코레일', url: 'https://www.korail.com' }],
  FLIGHT: [{ name: '대한항공', url: 'https://www.koreanair.com' }],
}

/** @param {'AVAILABLE' | 'UNAVAILABLE'} [status] */
export const priceSources = (status = 'AVAILABLE') => ({
  transport: Object.entries(LINKS).map(([mode, bookingLinks]) => ({
    mode,
    status: mode === 'FLIGHT' ? 'LINK_ONLY' : status,
    searchableDays: status === 'AVAILABLE' && mode !== 'FLIGHT' ? 2 : null,
    bookingLinks,
  })),
})

/** @param {string} mode @param {string} name */
export const transportNode = (mode, name) => ({ id: `${mode}-${name}`, mode, name, cityName: name })

/** @param {string} gradeName @param {number | null} adultFare @param {string[]} [times] "HH:mm" */
export const fareOption = (gradeName, adultFare, times = ['09:00']) => ({
  gradeName,
  adultFare,
  departures: times.map((time) => ({ departAt: `2099-01-01T${time}:00+09:00`, arriveAt: null })),
})

/** @param {string} mode @param {ReturnType<typeof fareOption>[]} options @param {Record<string, unknown>} [over] */
export const transportFares = (mode, options, over = {}) => ({
  mode,
  origin: transportNode(mode, '서울'),
  destination: transportNode(mode, '부산'),
  requestedDate: '2099-01-01',
  state: options.length ? 'FARES' : 'NO_RESULT',
  basisDate: '2099-01-01',
  freshness: 'FRESH',
  fetchedAt: '2026-12-20T05:03:00Z',
  incomplete: false,
  options,
  ...over,
})

/** @param {{ transport?: number | null, unallocated?: number | null, version?: number }} [over] */
export function budgetSummary({ transport = 50_000, unallocated = 1_000_000, version = 1 } = {}) {
  const allocated = transport ?? 0
  const budget = unallocated === null ? null : allocated + unallocated
  return {
    budget,
    initialBudget: budget,
    spent: 0,
    remaining: budget,
    spentRate: null,
    allocated,
    unallocated,
    initialAllocated: null,
    initialPlanFrozenAt: null,
    places: [],
    commonCosts: ['transport', 'lodging', 'etc'].map((costType) => ({
      costType,
      plannedCost: costType === 'transport' ? transport : null,
      initialPlannedCost: null,
      spent: 0,
    })),
    version,
  }
}
