import { ApiError } from '@/shared/api/client'
import { isResultUnknown } from '@/domains/place/placeCost'
import { placeErrorText } from '@/domains/place/unavailable'

/** @type {Record<string, string>} */
const LOOKUP_ERROR_TEXT = {
  PRICE_SOURCE_UNAVAILABLE: '지금은 공연 정보를 볼 수 없어요. 담은 공연과 예산은 그대로예요.',
  RATE_LIMITED: '요청이 많아 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  RESOURCE_NOT_FOUND: '공연 정보를 찾을 수 없어요.',
  VALIDATION_ERROR: '날짜와 지역을 다시 확인해 주세요.',
  INVALID_REGION: '날짜와 지역을 다시 확인해 주세요.',
  NETWORK_ERROR: '연결이 끊겨 불러오지 못했어요. 다시 시도해 주세요.',
  TIMEOUT: '오래 걸려 기다리기를 멈췄어요. 다시 시도해 주세요.',
}

/** 같은 조건으로 바로 다시 물어도 결과가 같은 오류 */
const FINAL_CODES = ['RESOURCE_NOT_FOUND', 'VALIDATION_ERROR', 'INVALID_REGION']

/**
 * 공연 찾기와 상세의 실패 안내
 * @param {unknown} error
 * @returns {{ text: string, canRetry: boolean }}
 */
export function performanceError(error) {
  const code = error instanceof ApiError ? error.code : ''
  return {
    text: LOOKUP_ERROR_TEXT[code] ?? '공연 정보를 불러오지 못했어요. 다시 시도해 주세요.',
    canRetry: !FINAL_CODES.includes(code),
  }
}

/**
 * 공연을 담지 못한 안내
 * @param {unknown} error
 * @param {import('@/domains/place/unavailable').AddPlaceNotFoundCause | null} notFound 404의 원인
 */
export function addErrorText(error, notFound) {
  if (notFound === 'attraction-gone') return '공연 정보를 찾을 수 없어 담지 못했어요.'
  if (notFound === 'unknown') return '공연을 담지 못했어요. 잠시 뒤 다시 시도해 주세요.'
  if (error instanceof ApiError) {
    if (error.code === 'PERFORMANCE_NOT_AVAILABLE') return '끝났거나 지금은 확인되지 않는 공연이라 담을 수 없어요.'
    if (error.code === 'PRICE_SOURCE_UNAVAILABLE') return '지금은 공연을 새로 담을 수 없어요. 나중에 다시 시도해 주세요.'
  }
  if (isResultUnknown(error)) return '담았는지 확인하지 못했어요. 다시 눌러도 두 번 담기지 않아요.'
  return placeErrorText(error, '공연을 담지 못했어요. 다시 시도해 주세요.')
}
