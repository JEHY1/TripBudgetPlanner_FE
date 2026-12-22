import { formatFetchedAt } from '@/domains/transport/labels'
import { ApiError } from '@/shared/api/client'

/** @typedef {import('./api').PlaceFeeItem} PlaceFeeItem */

/** @type {Record<string, string>} */
const AVAILABILITY_TEXT = {
  OUTSIDE_PERIOD: '고른 기간에는 열리지 않아요.',
  DATES_UNKNOWN: '축제 날짜를 확인해 주세요.',
  UNCONFIRMED: '지금은 확인되지 않아요.',
}

/** 고른 기간에 갈 수 있는지 알려 준다. 갈 수 있으면 빈 글이다. @param {PlaceFeeItem} item */
export const availabilityText = ({ availability }) => AVAILABILITY_TEXT[availability] ?? ''

/**
 * 요금을 확인하지 못한 까닭과 할 수 있는 일. 금액을 읽었으면 빈 글이다.
 * @param {PlaceFeeItem} item
 * @param {boolean} checking 남은 곳을 이어서 확인하는 중인지
 */
export function feeNote({ feeState, fee }, checking) {
  // 저장된 금액이 있으면 그 금액을 쓸 수 있어 직접 넣으라고 하지 않는다.
  const manual = fee.sortAmount === null ? ' 금액을 직접 넣어 주세요.' : ''
  switch (feeState) {
    case 'READY':
      if (fee.sortAmount !== null) return ''
      return fee.text
        ? '요금 안내에서 금액을 하나로 정하지 못했어요. 원문을 보고 직접 넣어 주세요.'
        : '등록된 요금 안내가 없어요. 금액을 직접 넣어 주세요.'
    case 'PENDING':
      return checking ? '요금을 확인하고 있어요…' : '아직 요금을 확인하지 못했어요.'
    case 'LIMITED':
      return `오늘은 더 확인할 수 없어요.${manual}`
    case 'FAILED':
      return `불러오지 못했어요.${manual}`
    case 'NOT_SUPPORTED':
      return `요금 안내가 제공되지 않는 곳이에요.${manual}`
    default:
      return `지금은 요금 안내를 새로 받지 않는 곳이에요.${manual}`
  }
}

/** 보여 주는 안내나 금액을 언제 확인했는지. 보여 줄 것이 없으면 빈 글이다. @param {PlaceFeeItem} item */
export function checkedText({ fee }) {
  if (!fee.checkedAt || (!fee.text && fee.sortAmount === null)) return ''
  return `${formatFetchedAt(fee.checkedAt)}에 확인한 값이에요.${fee.freshness === 'SAVED' ? ' 지금은 다를 수 있어요.' : ''}`
}

/** @type {Record<string, string>} */
const LOOKUP_ERROR_TEXT = {
  PRICE_SOURCE_UNAVAILABLE: '지금은 요금 안내를 볼 수 없어요. 금액을 직접 넣을 수 있어요.',
  RATE_LIMITED: '요청이 많아 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  RESOURCE_NOT_FOUND: '여행을 찾을 수 없어요.',
  VALIDATION_ERROR: '날짜를 다시 확인해 주세요.',
  NETWORK_ERROR: '연결이 끊겨 불러오지 못했어요. 다시 시도해 주세요.',
  TIMEOUT: '오래 걸려 기다리기를 멈췄어요. 다시 시도해 주세요.',
}

/** 같은 조건으로 바로 다시 물어도 결과가 같은 오류 */
const FINAL_CODES = ['RESOURCE_NOT_FOUND', 'VALIDATION_ERROR']

/**
 * 담은 장소의 요금을 받지 못한 안내
 * @param {unknown} error
 * @returns {{ text: string, canRetry: boolean }}
 */
export function placeFeesError(error) {
  const code = error instanceof ApiError ? error.code : ''
  return {
    text: LOOKUP_ERROR_TEXT[code] ?? '요금 안내를 불러오지 못했어요. 다시 시도해 주세요.',
    canRetry: !FINAL_CODES.includes(code),
  }
}
