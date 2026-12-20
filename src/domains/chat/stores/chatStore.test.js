// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUTO_RESUME_LIMIT_MS, IN_PROGRESS_LIMIT_MS, RESEND_DELAYS_MS, useChatStore } from './chatStore'
import { CHAT_ANSWER_LIMIT_MS } from '../api'
import { PENDING_QUESTION_KEY } from '../pendingQuestion'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useWithdrawalStore } from '@/domains/auth/stores/withdrawalStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { configureSessionExpiredHandler, setAccessToken } from '@/shared/api/client'
import { json, usePinia } from '@/test/mountPage'
import { chatAnswer, chatConversation, chatMessage, chatStatus, deferred, problem, tripWorkspace } from '@/test/chatApi'

/** 질문 전송마다 차례로 쓰는 응답. 다 쓰면 실패한다. */
let answers
/** 보낸 질문의 키, 본문, 토큰 */
let sent
/** 질문이 아닌 요청의 응답 */
let routes
let calls
let chat

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const networkError = () => Promise.reject(new TypeError('Failed to fetch'))
const conversationGone = () =>
  problem(404, 'RESOURCE_NOT_FOUND', {}, { errors: [{ field: 'conversationId', code: 'NOT_FOUND' }] })
const stored = () => JSON.parse(sessionStorage.getItem(PENDING_QUESTION_KEY) ?? 'null')

function signIn(id = 'user-a') {
  useAuthStore().user = { id, loginId: id, nickname: id }
  setAccessToken(`token-${id}`)
  useTripStore().setOwner(id)
}

beforeEach(async () => {
  vi.useFakeTimers()
  usePinia()
  localStorage.clear()
  sessionStorage.clear()
  answers = []
  sent = []
  calls = []
  routes = { 'GET /chat/status': () => json(chatStatus()) }
  vi.stubGlobal(
    'fetch',
    vi.fn((url, init) => {
      const path = url.replace(/^.*\/api\/v1/, '')
      const call = `${init.method} ${path}`
      calls.push(call)
      const reply = () => {
        if (call === 'POST /chat/messages') {
          const headers = new Headers(init.headers)
          sent.push({ key: headers.get('Idempotency-Key'), body: init.body, token: headers.get('Authorization') })
          return (answers.shift() ?? (() => problem(500, 'NO_MORE_ANSWERS')))()
        }
        const found = Object.keys(routes).find((route) => call === route || call.startsWith(`${route}?`))
        return found ? routes[found]() : problem(404, 'RESOURCE_NOT_FOUND')
      }
      // 실제 fetch처럼 끊으면 바로 실패한다.
      return new Promise((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        if (init.signal?.aborted) reject(new DOMException('aborted', 'AbortError'))
        else Promise.resolve(reply()).then(resolve, reject)
      })
    }),
  )
  signIn()
  const trips = useTripStore()
  trips.workspaces = [tripWorkspace('t-1'), tripWorkspace('t-2')]
  trips.currentId = 't-1'
  chat = useChatStore()
  chat.enter('user-a')
  await tick()
})

afterEach(() => {
  chat.reset()
  setAccessToken(null)
  configureSessionExpiredHandler(() => undefined)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('질문 보내기', () => {
  it('대화, 여행, 질문을 모두 담아 보내고 다음 질문에 받은 대화 ID를 쓴다', async () => {
    answers = [() => chatAnswer('c-1', chatMessage('m-1')), () => chatAnswer('c-1', chatMessage('m-2'), 28)]
    chat.ask('첫 질문')
    await tick()
    expect(JSON.parse(sent[0].body)).toEqual({ conversationId: null, tripId: 't-1', message: '첫 질문' })
    expect(sent[0].key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/)
    await chat.chooseTrip(null)
    chat.ask('다음 질문')
    await tick()
    expect(JSON.parse(sent[1].body)).toEqual({ conversationId: 'c-1', tripId: null, message: '다음 질문' })
    expect(sent[1].key).not.toBe(sent[0].key)
    expect(chat.thread.messages.map((item) => item.id)).toEqual(['m-1', 'm-2'])
    expect(chat.status.usage.remaining).toBe(28)
  })

  it('답을 기다리는 동안 다시 눌러도 한 번만 보낸다', async () => {
    answers = [() => deferred().promise]
    expect(chat.ask('질문')).toBe(true)
    expect(chat.ask('질문')).toBe(false)
    await tick()
    expect(chat.ask('다른 질문')).toBe(false)
    expect(sent).toHaveLength(1)
  })

  it('75초가 지나도 기다리고, 제한 시간이 지나면 같은 키와 본문으로 다시 보낸다', async () => {
    answers = [() => deferred().promise, () => chatAnswer('c-1', chatMessage('m-1'))]
    chat.ask('질문')
    await tick(75_000)
    expect(sent).toHaveLength(1)
    expect(chat.waiting).toBe(true)
    await tick(CHAT_ANSWER_LIMIT_MS - 75_000 + RESEND_DELAYS_MS[0])
    expect(sent).toHaveLength(2)
    expect(sent[1]).toEqual(sent[0])
    expect(chat.thread.messages).toHaveLength(1)
  })
})

describe('재전송', () => {
  it('연결이 끊기면 정해진 만큼만 저절로, 그 뒤에는 눌렀을 때 같은 키와 처음 본문으로 보낸다', async () => {
    answers = [networkError, networkError, networkError, () => chatAnswer('c-1', chatMessage('m-1'))]
    chat.ask('질문')
    await tick()
    await chat.chooseTrip(null)
    await tick(60_000)
    expect(sent).toHaveLength(1 + RESEND_DELAYS_MS.length)
    expect(chat.pending.phase).toBe('failed')
    expect(stored().key).toBe(sent[0].key)
    chat.retryQuestion()
    await tick()
    expect(sent).toHaveLength(4)
    expect(new Set(sent.map((item) => `${item.key} ${item.body}`)).size).toBe(1)
    expect(JSON.parse(sent[3].body).tripId).toBe('t-1')
    expect(stored()).toBeNull()
  })

  it('응답 본문을 읽다 끊겨도 결과를 모르는 것으로 보고 같은 키로 다시 보낸다', async () => {
    answers = [() => new Response('{"conversation":', { status: 200 }), () => chatAnswer('c-1', chatMessage('m-1'))]
    chat.ask('질문')
    await tick(RESEND_DELAYS_MS[0])
    expect(sent[1]).toEqual(sent[0])
    expect(chat.pending).toBeNull()
  })

  it('처리 중이면 Retry-After 뒤 같은 키로 다시 보낸다', async () => {
    answers = [
      () => problem(409, 'IDEMPOTENCY_IN_PROGRESS', { 'Retry-After': '7' }),
      () => chatAnswer('c-1', chatMessage('m-1')),
    ]
    chat.ask('질문')
    await tick(6_900)
    expect(sent).toHaveLength(1)
    await tick(200)
    expect(sent[1]).toEqual(sent[0])
    expect(chat.thread.messages).toHaveLength(1)
  })

  it('계속 처리 중이어도 끝없이 다시 보내지 않고, 다시 누르면 같은 키를 쓴다', async () => {
    const busy = () => problem(409, 'IDEMPOTENCY_IN_PROGRESS', { 'Retry-After': '10' })
    answers = Array.from({ length: 50 }, () => busy)
    chat.ask('질문')
    await tick(10 * 60_000)
    expect(sent).toHaveLength(1 + IN_PROGRESS_LIMIT_MS / 10_000)
    expect(chat.pending.phase).toBe('failed')
    chat.retryQuestion()
    await tick()
    expect(sent.at(-1).key).toBe(sent[0].key)
  })

  it.each([
    [502, 'CHAT_AI_ERROR'],
    [504, 'CHAT_TIMEOUT'],
  ])('%i %s는 저절로 다시 보내지 않고, 다시 물으면 새 키와 지금 여행을 쓴다', async (status, code) => {
    answers = [() => problem(status, code), () => chatAnswer('c-1', chatMessage('m-1'))]
    chat.ask('질문')
    await tick(60_000)
    expect(sent).toHaveLength(1)
    expect(stored()).toBeNull()
    await chat.chooseTrip(null)
    chat.retryQuestion()
    await tick()
    expect(sent[1].key).not.toBe(sent[0].key)
    expect(JSON.parse(sent[1].body)).toEqual({ conversationId: null, tripId: null, message: '질문' })
  })

  it('중간 장비가 준 코드 없는 504는 처리됐을 수 있어 같은 키로 확인한다', async () => {
    answers = [() => new Response('<html>', { status: 504 }), () => chatAnswer('c-1', chatMessage('m-1'))]
    chat.ask('질문')
    await tick(RESEND_DELAYS_MS[0])
    expect(sent[1]).toEqual(sent[0])
  })

  it('결과를 모르는 전송 뒤 거절되면 같은 키를, 처음부터 거절되면 새 키를 쓴다', async () => {
    const limited = () => problem(429, 'CHAT_DAILY_LIMIT_EXCEEDED', { 'Retry-After': '3600' })
    answers = [networkError, limited, limited, limited]
    chat.ask('질문')
    await tick(RESEND_DELAYS_MS[0])
    expect(chat.pending.phase).toBe('failed')
    chat.retryQuestion()
    await tick()
    expect(new Set(sent.map((item) => item.key)).size).toBe(1)

    chat.discardQuestion()
    chat.ask('다른 질문')
    await tick()
    answers = [limited]
    chat.retryQuestion()
    await tick()
    expect(sent.at(-1).key).not.toBe(sent.at(-2).key)
  })

  it('혼잡하면 Retry-After 동안 다시 시도를 막는다', async () => {
    answers = [() => problem(503, 'CHAT_BUSY', { 'Retry-After': '5' }), () => chatAnswer('c-1', chatMessage('m-1'))]
    chat.ask('질문')
    await tick()
    chat.retryQuestion()
    await tick(4_000)
    expect(sent).toHaveLength(1)
    await tick(1_100)
    chat.retryQuestion()
    await tick()
    expect(sent).toHaveLength(2)
  })

  it('토큰을 갱신한 뒤의 자동 재요청도 같은 키와 본문이다', async () => {
    routes['POST /auth/refresh'] = () => json({ accessToken: 'token-new', tokenType: 'Bearer', expiresIn: 900 })
    answers = [() => problem(401, 'UNAUTHORIZED'), () => chatAnswer('c-1', chatMessage('m-1'))]
    chat.ask('질문')
    await tick()
    expect(sent.map((item) => item.token)).toEqual(['Bearer token-user-a', 'Bearer token-new'])
    expect([sent[1].key, sent[1].body]).toEqual([sent[0].key, sent[0].body])
  })

  it.each([
    ['서버가 대화라고 알려 주면 바로', { errors: [{ field: 'conversationId', code: 'NOT_FOUND' }] }, true],
    ['알려 주지 않으면 대화를 확인한 뒤', {}, false],
  ])('대화가 없어져 404면 %s 질문을 새 대화로 옮겨 새 키로 묻는다', async (_name, extra, told) => {
    routes['GET /chat/conversations/c-1/messages'] = () => json({ items: [], nextCursor: null })
    await chat.openConversation(chatConversation('c-1'))
    delete routes['GET /chat/conversations/c-1/messages']
    calls = []
    answers = [() => problem(404, 'RESOURCE_NOT_FOUND', {}, extra), () => chatAnswer('c-2', chatMessage('m-1'))]
    chat.ask('질문')
    await tick()
    expect(chat.pendingHere).toBe(true)
    expect(chat.pending.deleted).toBe(told)
    expect(calls.some((call) => call.startsWith('GET /chat/conversations/c-1/messages'))).toBe(!told)
    chat.retryQuestion()
    await tick()
    expect(JSON.parse(sent[1].body).conversationId).toBeNull()
    expect(sent[1].key).not.toBe(sent[0].key)
    expect(chat.thread.conversation.id).toBe('c-2')
  })

  it('여행이 없어져 404면 대화는 두고, 사용자가 여행을 다시 고를 때까지 다른 여행으로 묻지 않는다', async () => {
    routes['GET /chat/conversations/c-1/messages'] = () => json({ items: [], nextCursor: null })
    routes['GET /trips'] = () => json([tripWorkspace('t-2').trip])
    await chat.openConversation(chatConversation('c-1'))
    answers = [
      () => problem(404, 'RESOURCE_NOT_FOUND', {}, { errors: [{ field: 'tripId', code: 'NOT_FOUND' }] }),
      () => chatAnswer('c-1', chatMessage('m-1')),
    ]
    chat.ask('질문')
    await tick()
    expect(calls.some((call) => call.startsWith('GET /trips?'))).toBe(true)
    expect(chat.selectedTrip).toBeNull()
    expect(chat.pending).toMatchObject({ deleted: false, body: { conversationId: 'c-1' } })
    expect(chat.pending.errorText).toContain('여행을 다시 고른 뒤')
    chat.retryQuestion()
    await tick()
    expect(JSON.parse(sent[1].body)).toEqual({ conversationId: 'c-1', tripId: null, message: '질문' })
  })
})

describe('새로고침', () => {
  /** 저장소만 남기고 앱을 새로 연 것처럼 만든다. */
  async function reload() {
    chat.reset()
    usePinia()
    signIn()
    chat = useChatStore()
    chat.enter('user-a')
    await tick()
  }

  it('기다리던 질문을 같은 키와 본문으로 이어 가고, 끝나면 저장소에서 지운다', async () => {
    answers = [() => deferred().promise, () => chatAnswer('c-1', chatMessage('m-1', { answer: '이어 받은 답' }))]
    chat.ask('질문')
    await tick()
    expect(Object.keys(stored()).sort()).toEqual(['body', 'key', 'sentAt', 'userId'])
    await reload()
    expect(sent[1].key).toBe(sent[0].key)
    expect(sent[1].body).toBe(sent[0].body)
    expect(chat.thread.messages[0].answer).toBe('이어 받은 답')
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('이어 받은 답')
    expect(stored()).toBeNull()
  })

  it('오래된 질문은 저절로 보내지 않고 사용자가 누르기를 기다린다', async () => {
    answers = [() => deferred().promise]
    chat.ask('질문')
    await tick()
    const { sentAt } = stored()
    chat.reset()
    vi.setSystemTime(sentAt + AUTO_RESUME_LIMIT_MS + 1)
    await reload()
    expect(sent).toHaveLength(1)
    expect(chat.pending).toMatchObject({ phase: 'failed', uncertain: true })
  })
})

describe('기다리는 동안 다른 대화를 열거나 지운 경우', () => {
  beforeEach(() => {
    for (const id of ['c-1', 'c-2']) {
      routes[`GET /chat/conversations/${id}/messages`] = () => json({ items: [chatMessage(`${id}-old`)], nextCursor: null })
      routes[`DELETE /chat/conversations/${id}`] = () => new Response(null, { status: 204 })
    }
    routes['DELETE /chat/conversations'] = () => new Response(null, { status: 204 })
    routes['GET /chat/conversations'] = () =>
      json({ items: [chatConversation('c-1'), chatConversation('c-2')], nextCursor: null })
  })

  it('새 대화를 누른 뒤 온 답은 새 대화에 붙지 않고, 처음 대화로 돌아갈 수 있다', async () => {
    const late = deferred()
    answers = [() => late.promise]
    chat.ask('질문')
    await tick()
    chat.newConversation()
    expect(chat.pendingHere).toBe(false)
    await chat.openPendingQuestion()
    expect(chat.pendingHere).toBe(true)
    chat.newConversation()
    late.resolve(chatAnswer('c-9', chatMessage('m-9')))
    await tick()
    expect(chat.thread).toMatchObject({ conversation: null, messages: [] })
    expect(chat.lastAnswer.here).toBe(false)
  })

  it('다른 대화를 연 뒤 온 답은 그 대화에 붙지 않는다', async () => {
    const late = deferred()
    await chat.openConversation(chatConversation('c-1'))
    answers = [() => late.promise]
    chat.ask('질문')
    await tick()
    await chat.openConversation(chatConversation('c-2'))
    late.resolve(chatAnswer('c-1', chatMessage('m-new')))
    await tick()
    expect(chat.thread.messages.map((item) => item.id)).toEqual(['c-2-old'])
  })

  it('늦게 온 지난 메시지도 그 사이 연 다른 대화에 섞이지 않는다', async () => {
    const late = deferred()
    routes['GET /chat/conversations/c-1/messages'] = () => late.promise
    void chat.openConversation(chatConversation('c-1'))
    await chat.openConversation(chatConversation('c-2'))
    late.resolve(json({ items: [chatMessage('c-1-old')], nextCursor: null }))
    await tick()
    expect(chat.thread.messages.map((item) => item.id)).toEqual(['c-2-old'])
  })

  it('질문이 속한 대화를 지우면 그 질문을 끝내고 늦은 답을 버린다', async () => {
    const late = deferred()
    await chat.openConversation(chatConversation('c-1'))
    answers = [() => late.promise]
    chat.ask('질문')
    await tick()
    await chat.removeConversation('c-1')
    late.resolve(chatAnswer('c-1', chatMessage('m-new')))
    await tick(60_000)
    expect(chat.pending).toBeNull()
    expect(stored()).toBeNull()
    expect(chat.thread).toMatchObject({ conversation: null, messages: [] })
    expect(sent).toHaveLength(1)
  })

  it('모두 지우면 아직 대화가 없는 첫 질문도 끝내고, 뒤이어 온 404를 오류로 보여 주지 않는다', async () => {
    const late = deferred()
    await chat.loadConversations()
    answers = [() => late.promise, () => chatAnswer('c-9', chatMessage('m-9'))]
    chat.ask('질문')
    await tick()
    await chat.removeAllConversations()
    expect(chat.conversations).toEqual([])
    expect(stored()).toBeNull()
    late.resolve(conversationGone())
    await tick(60_000)
    expect(chat.pending).toBeNull()
    expect(sent).toHaveLength(1)
    expect(chat.ask('다음 질문')).toBe(true)
    await tick()
    expect(sent[1].key).not.toBe(sent[0].key)
    expect(chat.thread.messages.map((item) => item.id)).toEqual(['m-9'])
  })

  it.each([
    ['하나', 'DELETE /chat/conversations/c-1', () => chat.removeConversation('c-1')],
    ['모두', 'DELETE /chat/conversations', () => chat.removeAllConversations()],
  ])('%s 지우는 응답보다 질문의 404가 먼저 와도 질문을 남기지 않는다', async (_name, route, remove) => {
    const answer = deferred()
    const deleted = deferred()
    routes[route] = () => deleted.promise
    await chat.openConversation(chatConversation('c-1'))
    answers = [() => answer.promise]
    chat.ask('질문')
    await tick()
    const removing = remove()
    answer.resolve(conversationGone())
    await tick()
    deleted.resolve(new Response(null, { status: 204 }))
    await removing
    expect(chat.pending).toBeNull()
    expect(chat.thread).toMatchObject({ conversation: null, messages: [] })
  })

  it('다른 곳에서 지워 첫 질문이 404면 지워졌다고 알리고 새 키로 다시 물을 수 있다', async () => {
    answers = [networkError, conversationGone, () => chatAnswer('c-9', chatMessage('m-9'))]
    chat.ask('질문')
    await tick(RESEND_DELAYS_MS[0])
    expect(chat.pending).toMatchObject({ phase: 'failed', deleted: true, uncertain: false })
    expect(chat.pending.errorText).toContain('대화가 지워져서')
    expect(stored()).toBeNull()
    chat.retryQuestion()
    await tick()
    expect(sent[1].key).toBe(sent[0].key)
    expect(sent[2].key).not.toBe(sent[0].key)
    expect(chat.pending).toBeNull()
  })

  it('지우기 전에 보낸 목록 응답이 지운 대화를 되살리지 않는다', async () => {
    const late = deferred()
    routes['GET /chat/conversations'] = () => late.promise
    void chat.loadConversations()
    routes['GET /chat/conversations'] = () => json({ items: [chatConversation('c-2')], nextCursor: null })
    await chat.removeConversation('c-1')
    late.resolve(json({ items: [chatConversation('c-1'), chatConversation('c-2')], nextCursor: null }))
    await tick()
    expect(chat.conversations.map((item) => item.id)).toEqual(['c-2'])
  })

  it('이미 없는 대화를 지우면 지운 것으로 보고, 다른 실패는 목록에 남긴다', async () => {
    await chat.loadConversations()
    routes['DELETE /chat/conversations/c-1'] = () => problem(404, 'RESOURCE_NOT_FOUND')
    routes['DELETE /chat/conversations/c-2'] = () => problem(500, 'INTERNAL')
    await chat.removeConversation('c-1')
    await expect(chat.removeConversation('c-2')).rejects.toThrow()
    expect(chat.conversations.map((item) => item.id)).toEqual(['c-2'])
  })
})

describe('지난 메시지', () => {
  it('최신순으로 받은 것을 시간순으로 보여 주고 cursor로 이전 것을 앞에 붙인다', async () => {
    const pages = [
      { items: [chatMessage('m-4'), chatMessage('m-3')], nextCursor: 'a b' },
      { items: [chatMessage('m-3'), chatMessage('m-2'), chatMessage('m-1')], nextCursor: null },
    ]
    routes['GET /chat/conversations/c-1/messages'] = () => json(pages.shift())
    await chat.openConversation(chatConversation('c-1'))
    expect(chat.thread.messages.map((item) => item.id)).toEqual(['m-3', 'm-4'])
    await chat.loadOlderMessages()
    expect(calls.at(-1)).toBe('GET /chat/conversations/c-1/messages?limit=20&cursor=a%20b')
    expect(chat.thread.messages.map((item) => item.id)).toEqual(['m-1', 'm-2', 'm-3', 'm-4'])
  })
})

describe('계정 전환', () => {
  it('로그아웃하면 대화와 끝나지 않은 질문을 지우고 늦은 답을 받지 않는다', async () => {
    const late = deferred()
    routes['POST /auth/logout'] = () => new Response(null, { status: 204 })
    answers = [() => late.promise]
    chat.ask('A의 질문')
    await tick()
    await useAuthStore().logout()
    expect(stored()).toBeNull()
    signIn('user-b')
    chat.enter('user-b')
    late.resolve(chatAnswer('c-1', chatMessage('m-1')))
    await tick(60_000)
    expect(chat.pending).toBeNull()
    expect(chat.lastAnswer).toBeNull()
    expect(chat.thread.messages).toEqual([])
    expect(sent).toHaveLength(1)
  })

  it('토큰을 갱신하는 사이 계정이 바뀌면 이전 질문을 새 계정 토큰으로 보내지 않는다', async () => {
    const refresh = deferred()
    routes['POST /auth/refresh'] = () => refresh.promise
    answers = [() => problem(401, 'UNAUTHORIZED')]
    chat.ask('A의 질문')
    await tick()
    useAuthStore().clearSession()
    signIn('user-b')
    chat.enter('user-b')
    refresh.resolve(json({ accessToken: 'token-x', tokenType: 'Bearer', expiresIn: 900 }))
    await tick(60_000)
    expect(sent).toHaveLength(1)
  })

  it('세션이 만료되면 화면을 비우고, 다른 사용자가 로그인하면 남긴 질문도 지운다', async () => {
    answers = [() => deferred().promise]
    chat.ask('A의 질문')
    await tick()
    useAuthStore().clearSession()
    expect(chat.pending).toBeNull()
    expect(stored().userId).toBe('user-a')
    routes['POST /auth/login'] = () =>
      json({ accessToken: 'token-b', tokenType: 'Bearer', expiresIn: 900, user: { id: 'user-b', loginId: 'b', nickname: 'B' } })
    await useAuthStore().login('b', 'password')
    expect(stored()).toBeNull()
    chat.enter('user-b')
    expect(chat.pending).toBeNull()
  })

  it('세션이 만료된 뒤 같은 사용자가 돌아오면 기다리던 질문을 이어 간다', async () => {
    answers = [() => deferred().promise, () => chatAnswer('c-1', chatMessage('m-1'))]
    chat.ask('질문')
    await tick()
    useAuthStore().clearSession()
    signIn('user-a')
    chat.enter('user-a')
    await tick()
    expect(sent[1].key).toBe(sent[0].key)
    expect(chat.thread.messages).toHaveLength(1)
  })

  it('탈퇴하면 질문과 안내를 본 기록까지 지운다', async () => {
    answers = [() => deferred().promise]
    chat.markGuideSeen()
    chat.ask('질문')
    await tick()
    useWithdrawalStore().forget('user-a')
    expect(chat.pending).toBeNull()
    expect(stored()).toBeNull()
    expect(Object.keys(localStorage).filter((key) => key.includes('chat'))).toEqual([])
  })
})

describe('장소 담기', () => {
  const place = {
    id: 'p-1',
    attractionId: 'a-1',
    name: '성산일출봉',
    address: null,
    imageUrl: null,
    plannedCost: null,
    visitedOn: null,
    sortOrder: 0,
    removedAt: null,
  }
  let keys

  beforeEach(() => {
    keys = []
  })

  function onAdd(...replies) {
    routes['POST /trips/t-1/places'] = () => {
      const { headers } = vi.mocked(fetch).mock.calls.at(-1)[1]
      keys.push(new Headers(headers).get('Idempotency-Key'))
      return replies.shift()()
    }
  }
  const added = () => json(place, 201, { ETag: '"2"' })

  it('두 번 눌러도 한 번만 보내고, 담긴 뒤에는 여행의 장소 목록으로 담겼다고 본다', async () => {
    onAdd(added)
    const results = await Promise.all([chat.savePlace('a-1'), chat.savePlace('a-1')])
    expect(results).toEqual([true, false])
    expect(chat.placeState('a-1').state).toBe('saved')
    expect(await chat.savePlace('a-1')).toBe(false)
    expect(keys).toHaveLength(1)
    await chat.chooseTrip(null)
    expect(chat.placeState('a-1').state).toBe('ready')
  })

  it('결과를 모르는 실패는 같은 키로, 확정된 거절은 새 키로 다시 담는다', async () => {
    onAdd(networkError, () => problem(400, 'INVALID_ATTRACTION_ID'), added)
    await chat.savePlace('a-1')
    expect(chat.placeState('a-1').error).toBe('서버에 연결할 수 없어요. 다시 시도해 주세요.')
    await chat.savePlace('a-1')
    await chat.savePlace('a-1')
    expect(keys[1]).toBe(keys[0])
    expect(keys[2]).not.toBe(keys[1])
  })

  it('여행이 지워져 담지 못하면 알리고, 앱이 고른 다른 여행에는 담지 않는다', async () => {
    onAdd(() => problem(404, 'RESOURCE_NOT_FOUND'))
    routes['GET /trips'] = () => json([tripWorkspace('t-2').trip])
    await chat.savePlace('a-1')
    expect(chat.selectedTrip).toBeNull()
    expect(chat.placeState('a-1')).toEqual({ state: 'ready', error: '고른 여행이 지워졌어요. 담을 여행을 다시 골라 주세요.' })
    expect(await chat.savePlace('a-1')).toBe(false)
    expect(keys).toHaveLength(1)
  })

  it('결산이 끝난 여행에는 보내지 않고, 그 사이 결산됐으면 쉬운 말로 알린다', async () => {
    onAdd(() => problem(409, 'TRIP_COMPLETED'))
    await chat.savePlace('a-1')
    expect(chat.placeState('a-1').error).toContain('완료한 여행은 수정할 수 없어요')
    useTripStore().current.trip.status = 'COMPLETED'
    expect(chat.placeState('a-1').state).toBe('completed')
    expect(await chat.savePlace('a-1')).toBe(false)
    expect(keys).toHaveLength(1)
  })
})

it('서비스 워커는 요청을 가로채지 않아 챗봇 응답을 캐시하지 않는다', () => {
  const source = readFileSync('public/sw.js', 'utf8')
  expect(source).not.toMatch(/addEventListener\(\s*['"]fetch['"]/)
  expect(source).not.toMatch(/\bcaches\b/)
})
