import { ApiError } from '@/shared/api/client'
import { isUncertainResult } from '@/shared/api/idempotency'

const DEFAULT_WAIT_SECONDS = 10
const MAX_WAITS = 2

/** @type {Record<string, string>} */
const LOOKUP_ERROR_TEXT = {
  PRICE_SOURCE_UNAVAILABLE: '지금은 운임을 조회할 수 없어요. 금액을 직접 넣어 주세요.',
  PRICE_SOURCE_LIMIT_EXCEEDED: '오늘은 더 조회할 수 없어요. 금액을 직접 넣어 주세요.',
  PRICE_SOURCE_ERROR: '운임 정보를 받지 못했어요. 다시 시도하거나 금액을 직접 넣어 주세요.',
  RATE_LIMITED: '요청이 많아 조회하지 못했어요. 잠시 뒤 다시 시도해 주세요.',
  RESOURCE_NOT_FOUND: '고른 출발지나 도착지를 더는 조회할 수 없어요. 다시 골라 주세요.',
  VALIDATION_ERROR: '출발지, 도착지, 날짜를 다시 확인해 주세요.',
  NETWORK_ERROR: '연결이 끊겨 조회하지 못했어요. 다시 시도해 주세요.',
  TIMEOUT: '조회가 오래 걸려 기다리기를 멈췄어요. 다시 시도해 주세요.',
}

/** 같은 조건으로 다시 물어도 결과가 같은 오류 */
const FINAL_CODES = ['PRICE_SOURCE_UNAVAILABLE', 'PRICE_SOURCE_LIMIT_EXCEEDED', 'RESOURCE_NOT_FOUND', 'VALIDATION_ERROR']

/**
 * 운임 조회와 지점 검색의 실패 안내
 * @param {unknown} error
 * @returns {{ text: string, canRetry: boolean }}
 */
export function lookupError(error) {
  const code = error instanceof ApiError ? error.code : ''
  return {
    text: LOOKUP_ERROR_TEXT[code] ?? '조회하지 못했어요. 다시 시도하거나 금액을 직접 넣어 주세요.',
    canRetry: !FINAL_CODES.includes(code),
  }
}

/**
 * `429 RATE_LIMITED`면 `Retry-After`만큼 기다렸다가 다시 보낸다. 다른 오류는 바로 던진다.
 * @template T
 * @param {() => Promise<T>} send
 * @param {AbortSignal} signal 끊으면 기다리기를 멈추고 다시 보내지 않는다
 * @param {(seconds: number) => void} onWait
 * @returns {Promise<T>}
 */
export async function waitOutRateLimit(send, signal, onWait) {
  for (let waits = 0; ; waits++) {
    try {
      return await send()
    } catch (error) {
      const limited = error instanceof ApiError && error.code === 'RATE_LIMITED'
      if (!limited || waits >= MAX_WAITS || signal.aborted) throw error
      const seconds = error.retryAfterSeconds ?? DEFAULT_WAIT_SECONDS
      onWait(seconds)
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, seconds * 1000)
        signal.addEventListener('abort', () => {
          clearTimeout(timer)
          resolve(undefined)
        })
      })
      if (signal.aborted) throw error
    }
  }
}

/**
 * 예산에 더하는 요청이 처리됐는지 알 수 없는 오류. 같은 키와 같은 본문으로만 다시 보내야 한다.
 * 401은 처리되지 않았지만, 앞선 전송이 있었을 수 있어 다시 로그인한 뒤 같은 키로 확인한다.
 * @param {unknown} error
 */
export const isAdditionUnconfirmed = (error) =>
  !(error instanceof ApiError) || isUncertainResult(error) || error.status >= 500 || error.status === 401

/**
 * 예산에 더하지 못한 확정 오류의 안내
 * @param {unknown} error
 */
export function additionErrorText(error) {
  if (error instanceof ApiError) {
    if (error.status === 412) return '그사이 여행이나 예산이 바뀌었어요. 새 금액을 확인한 뒤 다시 더해 주세요.'
    if (error.code === 'TRIP_COMPLETED') return '완료한 여행에는 더할 수 없어요. 여행을 다시 시작해야 더할 수 있어요.'
    if (error.code === 'VALIDATION_ERROR') return '더할 금액을 다시 확인해 주세요.'
    if (error.code === 'IDEMPOTENCY_RESULT_EXPIRED') {
      return '시간이 오래 지나 결과를 확인할 수 없어요. 예산 관리에서 교통비를 확인해 주세요.'
    }
    if (error.status === 404) return '지금은 여기서 더할 수 없어요. 예산 관리에서 교통비를 직접 고쳐 주세요.'
  }
  return '교통비를 더하지 못했어요. 다시 시도해 주세요.'
}
