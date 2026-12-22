import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/shared/api/client'
import { sharingErrorText } from './errors'
import { createIdempotentSender } from './send'

const failure = (status, code, retryAfter = null) => new ApiError(status, code, retryAfter)

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** 답을 차례로 돌려주고 받은 키를 적는다. */
function replies(...answers) {
  const keys = []
  const send = async (key) => {
    keys.push(key)
    const answer = answers.shift()
    if (answer instanceof Error) throw answer
    return answer
  }
  return { keys, send }
}

describe('멱등 키가 필요한 요청', () => {
  it('결과를 모르는 실패는 같은 키로 다시 보낸다', async () => {
    const { keys, send } = replies(failure(0, 'NETWORK_ERROR'), failure(500, 'INTERNAL_ERROR'), 'ok')
    const result = createIdempotentSender().run('a', send)
    await vi.runAllTimersAsync()
    expect(await result).toBe('ok')
    expect(keys).toHaveLength(3)
    expect(new Set(keys).size).toBe(1)
  })

  it('끝내 모르면 키를 남겨, 다시 눌러도 같은 키로 보낸다', async () => {
    const down = () => failure(0, 'NETWORK_ERROR')
    const { keys, send } = replies(down(), down(), down(), 'ok')
    const sender = createIdempotentSender()
    const first = sender.run('a', send).catch((error) => error.code)
    await vi.runAllTimersAsync()
    expect(await first).toBe('NETWORK_ERROR')
    expect(await sender.run('a', send)).toBe('ok')
    expect(new Set(keys).size).toBe(1)
  })

  it('두 번 눌러도 한 번만 보낸다', async () => {
    const { keys, send } = replies('ok', 'again')
    const sender = createIdempotentSender()
    expect(await Promise.all([sender.run('a', send), sender.run('a', send)])).toEqual(['ok', 'ok'])
    expect(keys).toHaveLength(1)
  })

  it.each([
    [503, 'TRIP_SHARING_UNAVAILABLE'],
    [429, 'RATE_LIMITED'],
    [409, 'TRIP_MEMBER_LIMIT'],
  ])('확실한 거절(%i %s)은 되풀이하지 않고, 다음에는 새 키를 쓴다', async (status, code) => {
    const { keys, send } = replies(failure(status, code), 'ok')
    const sender = createIdempotentSender()
    await expect(sender.run('a', send)).rejects.toMatchObject({ code })
    expect(keys).toHaveLength(1)
    await sender.run('a', send)
    expect(new Set(keys).size).toBe(2)
  })
})

describe('오류 안내', () => {
  it.each([
    'TRIP_PERMISSION_DENIED', 'OWNER_CANNOT_LEAVE', 'RESOURCE_NOT_FOUND', 'USER_NOT_FOUND', 'CANNOT_INVITE_SELF', 'ALREADY_MEMBER',
    'INVITATION_ALREADY_PENDING', 'TRIP_MEMBER_LIMIT', 'INVITATION_NOT_PENDING', 'INVITATION_EXPIRED', 'INVITATION_CANCELLED',
    'TRIP_SHARING_UNAVAILABLE', 'INVITATION_NOT_FOUND', 'INVITATION_ALREADY_USED',
  ])('%s는 이유를 우리말로 알린다', (code) => {
    const text = sharingErrorText(failure(400, code), '모르는 오류')
    expect(text).not.toBe('모르는 오류')
    expect(text).not.toMatch(/[A-Z]{2,}/)
  })

  it('모르는 코드는 화면의 기본 안내를 쓴다', () => {
    expect(sharingErrorText(failure(418, 'SOMETHING_NEW'), '기본 안내')).toBe('기본 안내')
  })

  it.each([[30, '30초'], [61, '2분'], [600, '10분'], [7000, '2시간'], [null, '잠시']])('429는 %s초 뒤를 %s 뒤로 안내한다', (seconds, text) => {
    expect(sharingErrorText(failure(429, 'RATE_LIMITED', seconds), '')).toContain(`${text} 뒤에 다시`)
  })
})
