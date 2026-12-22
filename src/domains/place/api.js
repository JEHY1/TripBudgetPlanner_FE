import { apiRequest, limitRequest } from '@/shared/api/client'

/** 서버가 외부 안내를 8초까지 받아 온다. 토큰 갱신을 더해 계약의 최소 15초보다 길게 둔다. */
export const PLACE_FEES_LIMIT_MS = 20_000

/**
 * @typedef {'READY' | 'PENDING' | 'LIMITED' | 'FAILED' | 'SKIPPED' | 'NOT_SUPPORTED'} FeeState
 * @typedef {'AVAILABLE' | 'OUTSIDE_PERIOD' | 'DATES_UNKNOWN' | 'UNCONFIRMED'} Availability
 *
 * @typedef {object} PlaceFeeItem 담은 장소 하나의 요금
 * @property {string} tripPlaceId
 * @property {string | null} attractionId
 * @property {string | null} performanceId
 * @property {string} name
 * @property {string | null} startDate 축제와 공연만 있다
 * @property {string | null} endDate
 * @property {Availability} availability
 * @property {FeeState} feeState
 * @property {import('@/domains/performance/api').PerformanceFee} fee 관광지와 공연의 형식이 같다(계약 `FeeInfo`)
 *
 * @typedef {object} PlaceFees
 * @property {number | null} retryAfterSeconds 이어 받을 곳이 남았을 때만 있다
 * @property {PlaceFeeItem[]} items 비용이 적은 순서
 */

/** @param {any} value */
const isIdOrNull = (value) => value === null || typeof value === 'string'

/** @param {any} value */
const isAmount = (value) => Number.isSafeInteger(value) && value >= 0

/** @param {any} fee */
const isFee = (fee) =>
  typeof fee?.priceState === 'string' &&
  (fee.sortAmount === null || isAmount(fee.sortAmount)) &&
  (fee.suggestedAmount === null || isAmount(fee.suggestedAmount)) &&
  Array.isArray(fee.suggestions) &&
  fee.suggestions.every((/** @type {any} */ item) => isAmount(item?.amount))

/**
 * 담은 장소의 요금을 비용이 적은 순서로 받는다. 한 번에 다 받지 못하면 같은 요청을 다시 보내 이어 받는다.
 * @param {string} tripId
 * @param {{ from: string, to: string }} period
 * @param {AbortSignal} signal
 * @returns {Promise<PlaceFees>}
 */
export async function getPlaceFees(tripId, { from, to }, signal) {
  const path = `/trips/${encodeURIComponent(tripId)}/place-fees?${new URLSearchParams({ from, to })}`
  const response = await limitRequest(
    PLACE_FEES_LIMIT_MS,
    (limited) => apiRequest(path, { signal: limited }),
    signal,
  )
  const valid =
    (response?.retryAfterSeconds === null || isAmount(response?.retryAfterSeconds)) &&
    Array.isArray(response.items) &&
    response.items.every(
      (/** @type {any} */ item) =>
        typeof item?.tripPlaceId === 'string' &&
        typeof item.name === 'string' &&
        isIdOrNull(item.attractionId) &&
        isIdOrNull(item.performanceId) &&
        isFee(item.fee),
    )
  if (!valid) throw new Error('INVALID_API_RESPONSE')
  return response
}
