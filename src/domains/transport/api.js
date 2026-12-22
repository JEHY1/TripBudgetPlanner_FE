import { apiRequest, limitRequest } from '@/shared/api/client'
import { TRANSPORT_MODES } from './labels'

/**
 * 조회 하나를 기다리는 시간. 서버가 외부 운임을 기다리는 시간과 토큰 갱신을 더해
 * 계약의 최소 15초보다 길게 둔다.
 */
export const TRANSPORT_LIMIT_MS = 20_000

/**
 * @typedef {import('./labels').TransportMode} TransportMode
 * @typedef {{ name: string, url: string }} BookingLink
 * @typedef {{ mode: TransportMode, status: 'AVAILABLE' | 'UNAVAILABLE' | 'LINK_ONLY', bookingLinks: BookingLink[] }} PriceSource
 * @typedef {{ id: string, mode: TransportMode, name: string, cityName: string | null }} TransportNode
 *
 * @typedef {object} TransportFares 한 수단, 한 방향, 하루의 기준 운임
 * @property {TransportMode} mode
 * @property {TransportNode} origin
 * @property {TransportNode} destination
 * @property {string} requestedDate
 * @property {'FARES' | 'REFERENCE' | 'NO_RESULT'} state
 * @property {string} basisDate
 * @property {'FRESH' | 'SAVED'} freshness
 * @property {string} fetchedAt
 * @property {boolean} incomplete
 * @property {{ gradeName: string, adultFare: number | null, departures: { departAt: string, arriveAt: string | null }[] }[]} options
 */

/** @param {unknown} valid */
function assertResponse(valid) {
  if (!valid) throw new Error('INVALID_API_RESPONSE')
}

/** @param {unknown} value */
const isText = (value) => typeof value === 'string'

/**
 * @param {string} path
 * @param {AbortSignal} signal
 */
const get = (path, signal) =>
  limitRequest(TRANSPORT_LIMIT_MS, (limited) => apiRequest(path, { signal: limited }), signal)

/**
 * 교통수단마다 조회할 수 있는지와 공식 예매처 링크, 공연과 담은 장소의 요금을 볼 수 있는지.
 * 그 기능이 없는 서버의 응답에는 `performance`나 `placeFee`가 없어 꺼진 것으로 본다.
 * @param {AbortSignal} signal
 * @returns {Promise<{ transport: PriceSource[], performanceAvailable: boolean, placeFeeAvailable: boolean }>}
 */
export async function getPriceSources(signal) {
  const response = await get('/price-sources', signal)
  assertResponse(Array.isArray(response?.transport))
  const transport = response.transport
    .filter((/** @type {any} */ source) => TRANSPORT_MODES.includes(source?.mode))
    .map((/** @type {any} */ source) => ({
      ...source,
      bookingLinks: (source.bookingLinks ?? []).filter(
        (/** @type {any} */ link) => isText(link?.name) && isText(link.url) && link.url.startsWith('https://'),
      ),
    }))
  return {
    transport,
    performanceAvailable: response.performance?.status === 'AVAILABLE',
    placeFeeAvailable: response.placeFee?.status === 'AVAILABLE',
  }
}

/**
 * 터미널과 역 검색
 * @param {TransportMode} mode
 * @param {string} keyword
 * @param {AbortSignal} signal
 * @returns {Promise<TransportNode[]>}
 */
export async function searchTransportNodes(mode, keyword, signal) {
  const nodes = await get(`/transport-nodes?${new URLSearchParams({ mode, keyword })}`, signal)
  assertResponse(Array.isArray(nodes) && nodes.every((node) => isText(node?.id) && isText(node.name)))
  return nodes
}

/**
 * 한 수단, 한 방향, 하루의 공식 기준 운임
 * @param {{ originId: string, destinationId: string, date: string }} query
 * @param {AbortSignal} signal
 * @returns {Promise<TransportFares>}
 */
export async function getTransportFares({ originId, destinationId, date }, signal) {
  const fares = await get(`/transport-fares?${new URLSearchParams({ originId, destinationId, date })}`, signal)
  assertResponse(
    TRANSPORT_MODES.includes(fares?.mode) &&
      ['FARES', 'REFERENCE', 'NO_RESULT'].includes(fares.state) &&
      isText(fares.basisDate) &&
      isText(fares.fetchedAt) &&
      isText(fares.origin?.name) &&
      isText(fares.destination?.name) &&
      Array.isArray(fares.options) &&
      fares.options.every(
        (/** @type {any} */ option) =>
          isText(option?.gradeName) &&
          (option.adultFare === null || (Number.isSafeInteger(option.adultFare) && option.adultFare > 0)) &&
          Array.isArray(option.departures),
      ),
  )
  return fares
}
