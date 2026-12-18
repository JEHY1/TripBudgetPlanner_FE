import { ApiError } from './client'

/** 새 사용자 의도마다 만드는 Idempotency-Key (소문자 UUID v4) */
export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}

/** 결과가 불확실해 같은 키·같은 본문으로 다시 보내도 안전한 오류 */
export function isUncertainResult(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  return (
    error.status === 0 ||
    error.status === 429 ||
    error.status === 502 ||
    error.status === 503 ||
    error.status === 504 ||
    error.code === 'IDEMPOTENCY_IN_PROGRESS'
  )
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 멱등 POST의 전송 재시도. 결과가 불확실한 오류만 같은 키로 1/2/4/8초(+지터) 간격, 최대 5회까지 보낸다.
 * `Retry-After`가 있으면 그 값을 우선한다. 400/409 등 확정 오류는 바로 던진다.
 * 호출자는 같은 키에 같은 본문만 보내야 한다.
 */
export async function sendWithTransportRetry<T>(send: () => Promise<T>, maxAttempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await send()
    } catch (error) {
      if (attempt >= maxAttempts || !isUncertainResult(error)) throw error
      const retryAfter = error instanceof ApiError ? error.retryAfterSeconds : null
      const backoff = 1000 * 2 ** (attempt - 1)
      await sleep(retryAfter !== null ? retryAfter * 1000 : backoff + Math.random() * 300)
    }
  }
}

export interface IdempotencyKeySnapshot {
  key: string
  body: string
}

/** 본문이 바뀌면 새 키, 같으면 기존 키를 돌려주는 키 보관함 (사용자 의도 1건 = 키 1개) */
export function createIdempotencyKeyHolder() {
  let key = ''
  let body = ''
  return {
    keyFor(requestBody: unknown): string {
      const serialized = JSON.stringify(requestBody)
      if (!key || serialized !== body) {
        key = newIdempotencyKey()
        body = serialized
      }
      return key
    },
    /** 확정 성공/확정 실패 뒤 다음 제출은 새 의도로 본다. */
    reset() {
      key = ''
      body = ''
    },
    /** 세션 만료로 화면을 떠날 때 키를 함께 보관해, 돌아와 같은 본문을 보내도 한 건만 생기게 한다. */
    snapshot(): IdempotencyKeySnapshot {
      return { key, body }
    },
    restore(saved: IdempotencyKeySnapshot) {
      key = saved.key
      body = saved.body
    },
  }
}
