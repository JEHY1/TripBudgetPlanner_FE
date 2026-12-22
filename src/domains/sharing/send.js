import { ApiError, limitRequest } from '@/shared/api/client'
import { createIdempotencyKeyHolder } from '@/shared/api/idempotency'

export const SEND_LIMIT_MS = 15_000
const RETRY_DELAYS_MS = [1000, 2000]

/** 처리됐는지 알 수 없는 실패. 같은 키로만 다시 보내야 한다. @param {unknown} error */
export function isResultUnknown(error) {
  if (!(error instanceof ApiError)) return true
  // 꺼져 있다는 503은 처리하지 않았다는 확실한 답이다.
  if (error.code === 'TRIP_SHARING_UNAVAILABLE') return false
  return error.status === 0 || error.status >= 500 || error.code === 'IDEMPOTENCY_IN_PROGRESS'
}

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 멱등 키가 필요한 요청 하나를 맡는다. 결과를 모르는 실패는 같은 키로 두 번 더 보내고, 그래도 모르면
 * 키를 남겨 사용자가 다시 눌러도 한 번만 처리되게 한다. 보내는 중에 다시 부르면 같은 요청을 함께 기다린다.
 */
export function createIdempotentSender() {
  const keys = createIdempotencyKeyHolder()
  /** @type {{ intent: string, promise: Promise<any> } | null} */
  let current = null

  /**
   * @template T
   * @param {string} intent 같은 의도인지 가르는 값. 바뀌면 새 키를 쓴다. 저장하거나 보내지 않는다.
   * @param {(key: string, signal: AbortSignal) => Promise<T>} send
   * @returns {Promise<T>}
   */
  function run(intent, send) {
    if (current?.intent === intent) return current.promise
    const key = keys.keyFor(intent)
    const promise = (async () => {
      try {
        for (let attempt = 0; ; attempt++) {
          try {
            const result = await limitRequest(SEND_LIMIT_MS, (signal) => send(key, signal))
            keys.reset()
            return result
          } catch (error) {
            if (!isResultUnknown(error)) keys.reset()
            if (!isResultUnknown(error) || attempt >= RETRY_DELAYS_MS.length) throw error
            await sleep(RETRY_DELAYS_MS[attempt])
          }
        }
      } finally {
        if (current?.promise === promise) current = null
      }
    })()
    current = { intent, promise }
    return promise
  }

  return { run, reset: keys.reset }
}
