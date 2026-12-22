import { apiRequest, limitRequest } from '@/shared/api/client'

/** 상세는 서버가 요금 안내를 새로 받아 오기도 해 넉넉히 기다린다. */
export const PERFORMANCE_LIMIT_MS = 20_000
const PAGE_SIZE = 20

/**
 * @typedef {import('./labels').PriceState} PriceState
 *
 * @typedef {object} PerformanceInfo 목록과 상세에 함께 있는 값
 * @property {string} id
 * @property {string} name
 * @property {string | null} venueName
 * @property {string | null} regionId
 * @property {string | null} sigunguName
 * @property {string | null} genreName
 * @property {string} startDate
 * @property {string} endDate
 *
 * @typedef {PerformanceInfo & { priceState: PriceState, sortAmount: number | null }} Performance
 *
 * @typedef {object} PerformancePage 비용이 적은 순서의 한 쪽
 * @property {Performance[]} items
 * @property {number} totalElements
 * @property {number} totalPages
 * @property {number} unknownCount
 * @property {number} uncheckedCount
 * @property {string | null} collectedThrough
 *
 * @typedef {object} PerformanceFeeState
 * @property {PriceState} priceState
 * @property {number | null} sortAmount
 * @property {string | null} checkedAt
 * @property {'FRESH' | 'SAVED' | null} freshness
 *
 * @typedef {import('@/domains/place/placeCost').PlaceFee & PerformanceFeeState} PerformanceFee
 *
 * @typedef {PerformanceInfo & { status: 'AVAILABLE' | 'ENDED' | 'UNCONFIRMED', fee: PerformanceFee, linkUrl: string | null }} PerformanceDetail
 */

/** @param {unknown} valid */
function assertResponse(valid) {
  if (!valid) throw new Error('INVALID_API_RESPONSE')
}

/** @param {any} value */
const isInfo = (value) =>
  typeof value?.id === 'string' &&
  typeof value.name === 'string' &&
  typeof value.startDate === 'string' &&
  typeof value.endDate === 'string'

/** @param {unknown} value */
const isAmount = (value) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/** @param {any} value */
const isPrice = (value) =>
  typeof value?.priceState === 'string' && (value.sortAmount === null || isAmount(value.sortAmount))

/**
 * 웹 주소만 링크로 쓴다. 다른 것은 링크를 만들지 않는다.
 * @param {unknown} url
 */
function webUrl(url) {
  if (typeof url !== 'string') return null
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol) ? url : null
  } catch {
    return null
  }
}

/**
 * @param {string} path
 * @param {AbortSignal} signal
 */
const get = (path, signal) =>
  limitRequest(PERFORMANCE_LIMIT_MS, (limited) => apiRequest(path, { signal: limited }), signal)

/**
 * 기간에 하루라도 여는 공연을 비용이 적은 순서로 찾는다.
 * @param {{ from: string, to: string, regionId: string, keyword: string, page: number }} query 지역과 검색어가 빈 글이면 조건에서 뺀다
 * @param {AbortSignal} signal
 * @returns {Promise<PerformancePage>}
 */
export async function searchPerformances({ from, to, regionId, keyword, page }, signal) {
  const params = new URLSearchParams({ from, to, page: String(page), size: String(PAGE_SIZE) })
  if (regionId) params.set('regionId', regionId)
  if (keyword) params.set('keyword', keyword)
  const response = await get(`/performances?${params}`, signal)
  assertResponse(
    Array.isArray(response?.items) &&
      response.items.every((/** @type {any} */ item) => isInfo(item) && isPrice(item)) &&
      isAmount(response.totalElements) &&
      isAmount(response.totalPages),
  )
  return response
}

/**
 * 공연 하나의 요금 안내와 링크. 끝났거나 확인되지 않는 공연도 온다.
 * @param {string} performanceId
 * @param {AbortSignal} signal
 * @returns {Promise<PerformanceDetail>}
 */
export async function getPerformance(performanceId, signal) {
  const detail = await get(`/performances/${encodeURIComponent(performanceId)}`, signal)
  assertResponse(
    isInfo(detail) &&
      typeof detail.status === 'string' &&
      isPrice(detail.fee) &&
      (detail.fee.suggestedAmount === null || isAmount(detail.fee.suggestedAmount)) &&
      Array.isArray(detail.fee.suggestions) &&
      detail.fee.suggestions.every((/** @type {any} */ item) => isAmount(item?.amount)),
  )
  return { ...detail, linkUrl: webUrl(detail.linkUrl) }
}
