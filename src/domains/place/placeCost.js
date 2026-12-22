import { ApiError } from '@/shared/api/client'
import { isUncertainResult } from '@/shared/api/idempotency'
import { formatWon } from '@/shared/utils/format'

/**
 * 장소 하나의 요금 안내. 예상 비용을 정할 때 원문을 보여 주고 읽어 낸 금액을 제안한다.
 * @typedef {object} PlaceFee
 * @property {string | null} text 요금 안내 원문. 일반 텍스트로만 그린다
 * @property {{ label: string | null, amount: number }[]} suggestions
 * @property {number | null} suggestedAmount
 */

/** 예상 비용. 정하지 않은 것과 무료로 확인한 것을 구분한다. @param {number | null} cost */
export function costText(cost) {
  if (cost === null) return '미정'
  return cost === 0 ? '0원(무료)' : formatWon(cost)
}

/**
 * 장소를 담거나 비용을 저장한 것이 처리됐는지 알 수 없는 오류. 담기는 같은 키와 같은 본문으로만 다시 보낸다.
 * 서버가 코드로 거절한 503은 그 키에 저장된 답이라 새 키로 보내야 한다.
 * @param {unknown} error
 */
export function isResultUnknown(error) {
  if (!(error instanceof ApiError)) return true
  if (error.code === 'PRICE_SOURCE_UNAVAILABLE') return false
  return isUncertainResult(error) || error.status >= 500 || error.status === 401
}
