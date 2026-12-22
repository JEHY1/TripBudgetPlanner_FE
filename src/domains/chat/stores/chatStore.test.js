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
/** 서버에 있는 대화. 키는 여행 ID이고 "여행 없음"은 `none`이다. */
let talks
let calls
let chat

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const networkError = () => Promise.reject(new TypeError('Failed to fetch'))
const conversationGone = () =>
  problem(404, 'RESOURCE_NOT_FOUND', {}, { errors: [{ field: 'conversationId', code: 'NOT_FOUND' }] })
const tripGone = () => problem(404, 'RESOURCE_NOT_FOUND', {}, { errors: [{ field: 'tripId', code: 'NOT_FOUND' }] })
const noContent = () => new Response(null, { status: 204 })
const messageIds = () => chat.thread.messages.map((item) => item.id)
const bodies = () => sent.map((item) => JSON.parse(item.body))
/** 서버에 있는 대화 하나. 메시지(ID나 내용)는 오래된 것부터 적는다. */
const talk = (tripId, id, ...messages) => ({ conversation: chatConversation(id, { tripId }), messages })
const listOf = (tripId) => json({ items: talks[tripId] ? [talks[tripId].conversation] : [], nextCursor: null })
/** 실제 서버처럼, 답을 준 질문은 그 여행의 대화에 남긴다. */
async function keepAnswer({ conversationId, tripId }, response) {
  if (!response.ok) return response
  const answer = await response.clone().json().catch(() => null)
  const id = answer?.conversation?.id
  if (!id) return response
  const kept = (talks[tripId ?? 'none'] ??= talk(tripId, id))
  if (kept.conversation.id === id && (!conversationId || conversationId === id) && !kept.messages.some((item) => (item.id ?? item) === answer.message.id)) {
    kept.messages.push(answer.message)
  }
  return response
}
/** 서버의 대화를 바꾼 뒤 챗봇을 새로 연 것처럼 다시 불러온다. */
async function reopen() {
  chat.reset()
  chat.enter('user-a')
  await tick()
}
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
  talks = {}
  routes = {
    'GET /chat/status': () => json(chatStatus()),
    'GET /chat/conversations': (path) => listOf(new URLSearchParams(path.split('?')[1]).get('tripId')),
  }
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
          return Promise.resolve((answers.shift() ?? (() => problem(500, 'NO_MORE_ANSWERS')))()).then((response) =>
            keepAnswer(JSON.parse(init.body), response),
          )
        }
        const found = Object.keys(routes).find((route) => call === route || call.startsWith(`${route}?`))
        if (found) return routes[found](path)
        const id = path.match(/^\/chat\/conversations\/([^/?]+)\/messages/)?.[1]
        const open = init.method === 'GET' && Object.values(talks).find((item) => item.conversation.id === id)
        if (open) return json({ items: open.messages.map((item) => (item.id ? item : chatMessage(item))).reverse(), nextCursor: null })
        return problem(404, 'RESOURCE_NOT_FOUND')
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
    answers = [
      () => {
        talks['t-1'] = talk('t-1', 'c-1', 'm-1')
        return chatAnswer('c-1', chatMessage('m-1'))
      },
      () => chatAnswer('c-1', chatMessage('m-2'), 28),
    ]
    chat.ask('첫 질문')
    await tick()
    expect(JSON.parse(sent[0].body)).toEqual({ conversationId: null, tripId: 't-1', message: '첫 질문' })
    expect(sent[0].key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/)
    chat.ask('다음 질문')
    await tick()
    expect(JSON.parse(sent[1].body)).toEqual({ conversationId: 'c-1', tripId: 't-1', message: '다음 질문' })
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
  ])('%i %s는 저절로 다시 보내지 않고, 다시 물으면 새 키로 같은 여행에 묻는다', async (status, code) => {
    answers = [() => problem(status, code), () => chatAnswer('c-1', chatMessage('m-1'))]
    chat.ask('질문')
    await tick(60_000)
    expect(sent).toHaveLength(1)
    expect(stored()).toBeNull()
    await chat.chooseTrip(null)
    chat.retryQuestion()
    await tick()
    expect(sent).toHaveLength(1)
    await chat.chooseTrip('t-1')
    chat.retryQuestion()
    await tick()
    expect(sent[1].key).not.toBe(sent[0].key)
    expect(JSON.parse(sent[1].body)).toEqual({ conversationId: null, tripId: 't-1', message: '질문' })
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
    ['서버가 대화라고 알려 주면', { errors: [{ field: 'conversationId', code: 'NOT_FOUND' }] }, true],
    ['알려 주지 않으면 대화를 확인한 뒤', {}, false],
  ])('합쳐져 사라진 대화라 404면 %s 그 여행의 대화를 다시 불러오고, 눌러야만 새 키로 묻는다', async (_name, extra, told) => {
    talks['t-1'] = talk('t-1', 'c-1', 'm-1')
    await reopen()
    talks['t-1'] = talk('t-1', 'c-2', 'm-1', 'm-2')
    answers = [() => problem(404, 'RESOURCE_NOT_FOUND', {}, extra), () => chatAnswer('c-2', chatMessage('m-3'))]
    chat.ask('질문')
    await tick(60_000)
    expect(sent).toHaveLength(1)
    expect(chat.pending).toMatchObject({ phase: 'failed', deleted: told })
    expect(chat.thread.conversation.id).toBe('c-2')
    expect(messageIds()).toEqual(['m-1', 'm-2'])
    chat.retryQuestion()
    await tick()
    expect(bodies()[1]).toEqual({ conversationId: 'c-2', tripId: 't-1', message: '질문' })
    expect(sent[1].key).not.toBe(sent[0].key)
    expect(messageIds()).toEqual(['m-1', 'm-2', 'm-3'])
  })

  it.each([
    ['대화가 있으면 그 ID로', 'c-2'],
    ['없으면 null로', null],
  ])('409 CHAT_TRIP_MISMATCH면 대화를 다시 불러온 뒤 알리고, 눌렀을 때만 %s 묻는다', async (_name, id) => {
    talks['t-1'] = talk('t-1', 'c-1', 'm-1')
    await reopen()
    if (id) talks['t-1'] = talk('t-1', id, 'm-2')
    else delete talks['t-1']
    const list = deferred()
    routes['GET /chat/conversations'] = () => list.promise
    answers = [() => problem(409, 'CHAT_TRIP_MISMATCH'), () => chatAnswer('c-2', chatMessage('m-3'))]
    chat.ask('질문')
    await tick()
    expect(chat.pending.errorText).toContain('다시 불러오고 있어요')
    chat.retryQuestion()
    list.resolve(listOf('t-1'))
    await tick(60_000)
    expect(sent).toHaveLength(1)
    expect(stored()).toBeNull()
    expect(chat.pending).toMatchObject({ phase: 'failed', uncertain: false, retryBlocked: false })
    expect(chat.pending.errorText).toContain('대화가 바뀌어')
    expect(messageIds()).toEqual(id ? ['m-2'] : [])
    chat.retryQuestion()
    await tick()
    expect(bodies()[1]).toEqual({ conversationId: id, tripId: 't-1', message: '질문' })
    expect(sent[1].key).not.toBe(sent[0].key)
  })

  it('답하는 사이 여행이 지워져 404면 그 대화를 닫고, 앱이 고른 다른 여행으로 묻지 않는다', async () => {
    talks['t-1'] = talk('t-1', 'c-1', 'm-1')
    talks['t-2'] = talk('t-2', 'c-2', 'm-2')
    await reopen()
    routes['GET /trips'] = () => json([tripWorkspace('t-2').trip])
    answers = [tripGone]
    chat.ask('질문')
    await tick(60_000)
    expect(calls.some((call) => call.startsWith('GET /trips?'))).toBe(true)
    expect(chat.selectedTrip).toBeNull()
    expect(messageIds()).toEqual([])
    expect(chat.pending).toBeNull()
    expect(stored()).toBeNull()
    expect(chat.closedTrip).toEqual({ tripId: 't-1', here: true, message: '질문' })
    expect(sent).toHaveLength(1)
  })
})

describe('새로고침', () => {
  /** 저장소만 남기고 앱을 새로 연 것처럼 만든다. */
  async function reload() {
    chat.reset()
    usePinia()
    signIn()
    useTripStore().workspaces = [tripWorkspace('t-1'), tripWorkspace('t-2')]
    useTripStore().currentId = 't-1'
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

describe('여행별 대화', () => {
  beforeEach(async () => {
    talks = {
      't-1': talk('t-1', 'c-1', 'a-1', 'a-2'),
      't-2': talk('t-2', 'c-2', 'b-1'),
      none: talk(null, 'c-0', 'n-1'),
    }
    await reopen()
  })

  it('여행마다, 여행 없음까지 자기 대화만 보여 주고 거기에 이어 묻는다', async () => {
    expect(messageIds()).toEqual(['a-1', 'a-2'])
    await switchTo('t-2')
    expect(messageIds()).toEqual(['b-1'])
    await switchTo(null)
    expect(messageIds()).toEqual(['n-1'])
    expect(calls).toContain('GET /chat/conversations?tripId=none')
    answers = [() => chatAnswer('c-0', chatMessage('n-2'))]
    chat.ask('여행 없이 질문')
    await tick()
    expect(bodies()).toEqual([{ conversationId: 'c-0', tripId: null, message: '여행 없이 질문' }])
    expect(messageIds()).toEqual(['n-1', 'n-2'])
    await switchTo('t-1')
    expect(messageIds()).toEqual(['a-1', 'a-2'])
  })

  it('대화가 없는 여행은 빈 대화로 시작하고, 확인하기 전에는 보내지 않는다', async () => {
    delete talks['t-2']
    const list = deferred()
    routes['GET /chat/conversations'] = () => list.promise
    await switchTo('t-2')
    expect(chat.thread).toMatchObject({ loading: true, loaded: false, messages: [] })
    expect(chat.ask('질문')).toBe(false)
    list.resolve(listOf('t-2'))
    await tick()
    expect(chat.thread).toMatchObject({ conversation: null, loaded: true, messages: [] })
    expect(chat.ask('질문')).toBe(true)
  })

  it('챗봇 밖에서 여행을 바꾸고 열면 그 여행의 대화가 열린다', async () => {
    await switchTo(null)
    useTripStore().currentId = 't-2'
    chat.enter('user-a')
    await tick()
    expect(messageIds()).toEqual(['b-1'])
  })

  it('빠르게 바꿔도 늦게 온 조회 응답이 지금 여행의 화면을 덮지 않는다', async () => {
    chat.reset()
    const late = deferred()
    routes['GET /chat/conversations/c-1/messages'] = () => late.promise
    chat.enter('user-a')
    await tick()
    await switchTo('t-2')
    late.resolve(json({ items: [chatMessage('a-1')], nextCursor: null }))
    await tick()
    expect(messageIds()).toEqual(['b-1'])
    await switchTo('t-1')
    expect(messageIds()).toEqual(['a-1'])
  })

  it('여행을 불러오는 사이 다른 것을 골랐으면 나중에 고른 대화가 남는다', async () => {
    const trip = deferred()
    vi.spyOn(useTripStore(), 'selectTrip').mockImplementation(async (id) => {
      await trip.promise
      useTripStore().currentId = id
    })
    const slow = chat.chooseTrip('t-2')
    await chat.chooseTrip(null)
    trip.resolve(undefined)
    await slow
    expect(chat.selectedTrip).toBeNull()
  })

  it('기다리는 동안 여행을 바꾸면 답은 물은 여행에 붙고, 다른 여행에서는 함께 묻지 못한다', async () => {
    const late = deferred()
    answers = [() => late.promise]
    chat.ask('질문')
    await tick()
    await switchTo('t-2')
    expect(chat.pending).toBeNull()
    expect(chat.pendingElsewhere.body.tripId).toBe('t-1')
    expect(chat.ask('다른 질문')).toBe(false)
    late.resolve(chatAnswer('c-1', chatMessage('a-3')))
    await tick()
    expect(messageIds()).toEqual(['b-1'])
    expect(chat.lastAnswer).toMatchObject({ tripId: 't-1', here: false })
    expect(chat.pendingElsewhere).toBeNull()
    await switchTo('t-1')
    expect(messageIds()).toEqual(['a-1', 'a-2', 'a-3'])
  })

  it('실패한 질문은 그 여행에 남아, 다른 여행에서 물어도 사라지지 않는다', async () => {
    answers = [() => problem(502, 'CHAT_AI_ERROR'), () => chatAnswer('c-2', chatMessage('b-2')), () => chatAnswer('c-1', chatMessage('a-3'))]
    chat.ask('A 질문')
    await tick()
    await switchTo('t-2')
    chat.ask('B 질문')
    await tick()
    expect(messageIds()).toEqual(['b-1', 'b-2'])
    await switchTo('t-1')
    expect(chat.pending).toMatchObject({ phase: 'failed', body: { message: 'A 질문' } })
    chat.retryQuestion()
    await tick()
    expect(bodies()[2]).toEqual({ conversationId: 'c-1', tripId: 't-1', message: 'A 질문' })
  })

  it('다른 기기에서 만든 대화에 이어졌으면 앞의 메시지까지 채우고, 못 채우면 다시 시도할 수 있다', async () => {
    delete talks['t-1']
    await reopen()
    answers = [
      () => {
        talks['t-1'] = talk('t-1', 'c-9', 'x-1', 'x-2', 'm-1')
        return chatAnswer('c-9', chatMessage('m-1'))
      },
    ]
    chat.ask('질문')
    await tick()
    expect(messageIds()).toEqual(['x-1', 'x-2', 'm-1'])

    delete talks['t-1']
    await reopen()
    routes['GET /chat/conversations/c-9/messages'] = () => problem(500, 'INTERNAL')
    answers = [
      () => {
        talks['t-1'] = talk('t-1', 'c-9', 'x-1', 'm-1')
        return chatAnswer('c-9', chatMessage('m-1'))
      },
    ]
    chat.ask('질문')
    await tick()
    expect(messageIds()).toEqual(['m-1'])
    expect(chat.thread).toMatchObject({ loaded: false, loading: false })
    expect(chat.thread.error).toContain('대화를 불러오지 못했어요.')
    delete routes['GET /chat/conversations/c-9/messages']
    await chat.loadThread()
    expect(messageIds()).toEqual(['x-1', 'm-1'])
  })

  it.each([
    ['다른 여행의 대화', 't-1', () => [chatConversation('c-2', { tripId: 't-2' })]],
    ['여행 조건 없이 준 전체 목록', 'none', () => [chatConversation('c-8', { tripId: null }), chatConversation('c-1', { tripId: 't-1' })]],
    ['여행 없음 자리에 온 여행 대화', 'none', () => [chatConversation('c-1', { tripId: 't-1' })]],
  ])('%s는 쓰지 않는다', async (_name, asked, items) => {
    routes['GET /chat/conversations'] = () => json({ items: items(), nextCursor: null })
    await reopen()
    if (asked === 'none') await switchTo(null)
    expect(chat.thread).toMatchObject({ conversation: null, loaded: true, messages: [] })
  })

  it('여행 ID가 숫자로 와도 같은 여행으로 본다', async () => {
    const trips = useTripStore()
    trips.workspaces = [tripWorkspace('7')]
    trips.currentId = '7'
    talks['7'] = talk(7, 'c-7', 'm-7')
    await reopen()
    expect(messageIds()).toEqual(['m-7'])
  })

  it('조회한 여행이 이미 삭제됐으면(404 tripId) 그 대화를 닫고 여행 목록을 맞춘다', async () => {
    routes['GET /chat/conversations'] = (path) => (path.includes('t-1') ? tripGone() : listOf('none'))
    routes['GET /trips'] = () => json([tripWorkspace('t-2').trip])
    await reopen()
    expect(chat.selectedTrip).toBeNull()
    expect(chat.closedTrip).toMatchObject({ tripId: 't-1', here: true })
    expect(useTripStore().trips.map((trip) => trip.id)).toEqual(['t-2'])
  })

  it('찾은 대화가 그 사이 합쳐져 없으면 한 번 더 찾는다', async () => {
    let first = true
    routes['GET /chat/conversations'] = () => {
      const items = [chatConversation(first ? 'c-old' : 'c-1', { tripId: 't-1' })]
      first = false
      return json({ items, nextCursor: null })
    }
    await reopen()
    expect(messageIds()).toEqual(['a-1', 'a-2'])
  })

  it('여행 목록을 받지 못했으면 여행 없음으로 잘못 묻지 않는다', async () => {
    const trips = useTripStore()
    chat.reset()
    trips.workspaces = []
    trips.currentId = ''
    trips.loadError = 'NETWORK_ERROR'
    calls = []
    chat.enter('user-a')
    await tick()
    expect(calls).toEqual(['GET /chat/status'])
    expect(chat.ask('질문')).toBe(false)
  })

  /** 화면처럼 여행을 고른 뒤 그 대화를 연다. */
  async function switchTo(tripId) {
    if (tripId) useTripStore().currentId = tripId
    await chat.chooseTrip(tripId)
    void chat.loadThread()
    await tick()
  }

  describe('다시 불러오기', () => {
    const page = (ids, nextCursor = null) => json({ items: ids.map((id) => chatMessage(id)).reverse(), nextCursor })

    it('챗봇을 열 때마다, 여행을 바꿀 때마다 최신 대화를 받고 그동안 받은 대화를 보여 준다', async () => {
      talks['t-1'].messages.push('a-3')
      chat.enter('user-a')
      expect(chat.thread).toMatchObject({ loaded: true, loading: true })
      expect(messageIds()).toEqual(['a-1', 'a-2'])
      await tick()
      expect(messageIds()).toEqual(['a-1', 'a-2', 'a-3'])

      await switchTo('t-2')
      talks['t-1'].messages.push('a-4')
      await switchTo('t-1')
      expect(messageIds()).toEqual(['a-1', 'a-2', 'a-3', 'a-4'])
    })

    it('실패하면 받은 대화로 계속 물을 수 있고, 다시 시도하면 안내가 사라진다', async () => {
      routes['GET /chat/conversations'] = networkError
      await chat.loadThread()
      expect(messageIds()).toEqual(['a-1', 'a-2'])
      expect(chat.thread).toMatchObject({ loaded: true, loading: false, error: null })
      expect(chat.thread.refreshError).toContain('최신 대화를 확인하지 못했어요.')
      routes['GET /chat/conversations'] = (path) => listOf(new URLSearchParams(path.split('?')[1]).get('tripId'))
      await chat.loadThread()
      expect(chat.thread.refreshError).toBeNull()
      expect(chat.ask('질문')).toBe(true)
    })

    it('늦게 온 갱신이 바꾼 여행의 화면을 덮지 않는다', async () => {
      const late = deferred()
      routes['GET /chat/conversations/c-1/messages'] = () => late.promise
      void chat.loadThread()
      await tick()
      await switchTo('t-2')
      late.resolve(page(['a-1', 'a-2', 'a-3']))
      await tick()
      expect(messageIds()).toEqual(['b-1'])
    })

    it.each([
      ['메시지 목록이', 'GET /chat/conversations/c-1/messages', () => page(['a-1', 'a-2'])],
      ['대화가 없다는 응답이', 'GET /chat/conversations', () => json({ items: [], nextCursor: null })],
    ])('질문을 보내기 전의 %s 답보다 늦게 와도 그 답을 덮지 않는다', async (_name, route, old) => {
      const late = deferred()
      const usual = routes[route]
      routes[route] = () => late.promise
      void chat.loadThread()
      await tick()
      const answer = deferred()
      answers = [() => answer.promise]
      expect(chat.ask('질문')).toBe(true)
      await tick()
      expect(chat.waiting).toBe(true)
      answer.resolve(chatAnswer('c-1', chatMessage('a-3')))
      await tick()
      if (usual) routes[route] = usual
      else delete routes[route]
      late.resolve(old())
      await tick()
      expect(messageIds()).toEqual(['a-1', 'a-2', 'a-3'])
      expect(chat.thread).toMatchObject({ loading: false, refreshError: null })
    })

    it('답을 기다리는 동안 갱신해도 질문은 그대로 기다린다', async () => {
      const answer = deferred()
      answers = [() => answer.promise]
      chat.ask('질문')
      await tick()
      talks['t-1'].messages.push('x-1')
      chat.enter('user-a')
      await tick()
      expect(messageIds()).toEqual(['a-1', 'a-2', 'x-1'])
      expect(chat.pending).toMatchObject({ phase: 'waiting', body: { message: '질문' } })
      answer.resolve(chatAnswer('c-1', chatMessage('a-3')))
      await tick()
      expect(messageIds()).toEqual(['a-1', 'a-2', 'x-1', 'a-3'])
      expect(sent).toHaveLength(1)
    })

    describe('응답보다 저장된 답을 먼저 받으면', () => {
      const saved = (id = 'a-3', over = {}) => chatMessage(id, { question: '질문', createdAt: new Date().toISOString(), ...over })
      const shown = () => chat.visibleMessages.map((item) => item.id)

      it('기다리는 동안 같은 질문을 두 번 보여 주지 않고, 응답이 오면 답을 한 번만 보여 준다', async () => {
        const answer = deferred()
        answers = [() => answer.promise]
        chat.ask('질문')
        await tick()
        talks['t-1'].messages.push(saved())
        await chat.loadThread()
        expect(chat.waiting).toBe(true)
        expect(shown()).toEqual(['a-1', 'a-2'])
        answer.resolve(chatAnswer('c-1', saved()))
        await tick()
        expect(chat.pending).toBeNull()
        expect(shown()).toEqual(['a-1', 'a-2', 'a-3'])
      })

      it.each([
        ['실패로 남은 뒤 갱신하면', false],
        ['갱신한 뒤 끝내 응답을 받지 못하면', true],
      ])('%s 실패로 두지 않고 그 답을 보여 준다', async (_name, refreshFirst) => {
        answers = Array.from({ length: 3 }, () => networkError)
        chat.ask('질문')
        await tick()
        talks['t-1'].messages.push(saved())
        if (refreshFirst) await chat.loadThread()
        await tick(RESEND_DELAYS_MS[0] + RESEND_DELAYS_MS[1])
        if (!refreshFirst) {
          expect(chat.pending.phase).toBe('failed')
          await chat.loadThread()
        }
        expect(chat.pending).toBeNull()
        expect(stored()).toBeNull()
        expect(shown()).toEqual(['a-1', 'a-2', 'a-3'])
        expect(chat.lastAnswer).toMatchObject({ message: { id: 'a-3' }, tripId: 't-1', here: true })
        expect(sent).toHaveLength(3)
      })

      it('전에 같은 글로 물은 답이나 서버가 거절한 질문은 이번 답으로 보지 않는다', async () => {
        talks['t-1'].messages.push(saved('a-3'), saved('a-0', { createdAt: '2020-01-01T00:00:00Z' }))
        await chat.loadThread()
        answers = [() => problem(502, 'CHAT_AI_ERROR')]
        chat.ask('질문')
        expect(shown()).toEqual(['a-1', 'a-2', 'a-3', 'a-0'])
        await tick()
        await chat.loadThread()
        expect(chat.pending.phase).toBe('failed')
      })
    })

    it('지우기 전에 보낸 갱신이 늦게 와도 지운 대화를 되살리지 않는다', async () => {
      const late = deferred()
      routes['GET /chat/conversations/c-1/messages'] = () => late.promise
      routes['DELETE /chat/conversations/c-1'] = noContent
      void chat.loadThread()
      await tick()
      await chat.removeConversation('t-1')
      late.resolve(page(['a-1', 'a-2']))
      await tick()
      expect(chat.thread).toMatchObject({ conversation: null, loaded: true, messages: [] })
    })

    it('지우는 사이 다른 기기에서 새로 시작한 대화를 받았으면 그 대화는 남긴다', async () => {
      const deleted = deferred()
      routes['DELETE /chat/conversations/c-1'] = () => deleted.promise
      const removing = chat.removeConversation('t-1')
      talks['t-1'] = talk('t-1', 'c-9', 'z-1')
      await chat.loadThread()
      deleted.resolve(noContent())
      await removing
      expect(messageIds()).toEqual(['z-1'])
    })

    it('다른 기기에서 지웠으면 비우고, 새로 만들었으면 그 대화로 바꿔 이어 묻는다', async () => {
      delete talks['t-1']
      await chat.loadThread()
      expect(chat.thread).toMatchObject({ conversation: null, loaded: true, messages: [] })
      talks['t-1'] = talk('t-1', 'c-9', 'z-1')
      await chat.loadThread()
      expect(messageIds()).toEqual(['z-1'])
      talks['t-1'] = talk('t-1', 'c-10', 'y-1')
      await chat.loadThread()
      expect(messageIds()).toEqual(['y-1'])
      answers = [() => chatAnswer('c-10', chatMessage('y-2'))]
      chat.ask('질문')
      await tick()
      expect(bodies()[0].conversationId).toBe('c-10')
    })

    describe('이전 메시지를 더 불러온 뒤', () => {
      /** cursor별 메시지 페이지 */
      let pages
      beforeEach(async () => {
        pages = { '': () => page(['m-3', 'm-4'], 'c3'), c3: () => page(['m-1', 'm-2'], 'c1') }
        routes['GET /chat/conversations/c-1/messages'] = (path) => pages[new URLSearchParams(path.split('?')[1]).get('cursor') ?? '']()
        await reopen()
        await chat.loadOlderMessages()
        expect(messageIds()).toEqual(['m-1', 'm-2', 'm-3', 'm-4'])
      })

      it('더 불러온 메시지와 다음 위치를 지킨다', async () => {
        pages[''] = () => page(['m-4', 'm-5'], 'c4')
        await chat.loadThread()
        expect(messageIds()).toEqual(['m-1', 'm-2', 'm-3', 'm-4', 'm-5'])
        expect(chat.thread.nextCursor).toBe('c1')
      })

      it('새 메시지가 한 페이지를 넘으면 이어질 때까지 받아 가운데가 빠지지 않는다', async () => {
        pages[''] = () => page(['m-7', 'm-8'], 'c7')
        pages.c7 = () => page(['m-5', 'm-6'], 'c5')
        pages.c5 = () => page(['m-3', 'm-4'], 'c3')
        await chat.loadThread()
        expect(messageIds()).toEqual(['m-1', 'm-2', 'm-3', 'm-4', 'm-5', 'm-6', 'm-7', 'm-8'])
        expect(chat.thread.nextCursor).toBe('c1')
      })

      it('갱신으로 시작 위치가 바뀌면 늦게 온 이전 메시지를 붙이지 않는다', async () => {
        const late = deferred()
        pages.c1 = () => late.promise
        const older = chat.loadOlderMessages()
        pages[''] = () => page(['m-4'])
        await chat.loadThread()
        late.resolve(page(['m-0']))
        await older
        expect(messageIds()).toEqual(['m-4'])
        expect(chat.thread).toMatchObject({ nextCursor: null, loadingOlder: false })
      })
    })
  })

  describe('지우기', () => {
    it('보고 있는 여행의 대화만 지우고, 그 질문의 늦은 답은 버린다', async () => {
      routes['DELETE /chat/conversations/c-1'] = noContent
      const late = deferred()
      answers = [() => late.promise]
      chat.ask('질문')
      await tick()
      await chat.removeConversation('t-1')
      late.resolve(chatAnswer('c-1', chatMessage('a-3')))
      await tick(60_000)
      expect(calls.filter((call) => call.startsWith('DELETE'))).toEqual(['DELETE /chat/conversations/c-1'])
      expect(chat.thread).toMatchObject({ conversation: null, loaded: true, messages: [] })
      expect(chat.pending).toBeNull()
      expect(stored()).toBeNull()
      await switchTo('t-2')
      expect(messageIds()).toEqual(['b-1'])
    })

    it('지우는 응답보다 질문의 404가 먼저 와도 질문을 남기지 않는다', async () => {
      const answer = deferred()
      const deleted = deferred()
      routes['DELETE /chat/conversations/c-1'] = () => deleted.promise
      answers = [() => answer.promise]
      chat.ask('질문')
      await tick()
      const removing = chat.removeConversation('t-1')
      delete talks['t-1']
      answer.resolve(conversationGone())
      await tick()
      deleted.resolve(noContent())
      await removing
      expect(chat.pending).toBeNull()
      expect(chat.thread).toMatchObject({ conversation: null, messages: [] })
    })

    it('이미 없는 대화면 지운 것으로 보고, 다른 실패면 그대로 둔다', async () => {
      routes['DELETE /chat/conversations/c-1'] = () => problem(500, 'INTERNAL')
      await expect(chat.removeConversation('t-1')).rejects.toThrow()
      expect(messageIds()).toEqual(['a-1', 'a-2'])
      routes['DELETE /chat/conversations/c-1'] = conversationGone
      await chat.removeConversation('t-1')
      expect(messageIds()).toEqual([])
    })
  })

  describe('여행 삭제', () => {
    beforeEach(() => {
      routes['DELETE /trips/t-1'] = noContent
    })

    it('그 여행의 대화와 질문만 비우고 늦은 답을 받지 않는다', async () => {
      const late = deferred()
      answers = [() => late.promise]
      chat.ask('질문')
      await tick()
      await useTripStore().deleteTrip('t-1')
      late.resolve(chatAnswer('c-1', chatMessage('a-3')))
      await tick(60_000)
      expect(stored()).toBeNull()
      expect(chat.waiting).toBe(false)
      expect(chat.lastAnswer).toBeNull()
      chat.enter('user-a')
      await tick()
      expect(chat.selectedTrip.id).toBe('t-2')
      expect(messageIds()).toEqual(['b-1'])
    })

    it('다른 여행을 삭제하면 보고 있는 대화는 그대로다', async () => {
      routes['DELETE /trips/t-2'] = noContent
      await useTripStore().deleteTrip('t-2')
      await tick()
      expect(chat.selectedTrip.id).toBe('t-1')
      expect(messageIds()).toEqual(['a-1', 'a-2'])
      expect(chat.closedTrip).toBeNull()
    })
  })
})

describe('지난 메시지', () => {
  it('최신순으로 받은 것을 시간순으로 보여 주고 cursor로 이전 것을 앞에 붙인다', async () => {
    const pages = [
      { items: [chatMessage('m-4'), chatMessage('m-3')], nextCursor: 'a b' },
      { items: [chatMessage('m-3'), chatMessage('m-2'), chatMessage('m-1')], nextCursor: null },
    ]
    talks['t-1'] = talk('t-1', 'c-1')
    routes['GET /chat/conversations/c-1/messages'] = () => json(pages.shift())
    await reopen()
    expect(messageIds()).toEqual(['m-3', 'm-4'])
    await chat.loadOlderMessages()
    expect(calls.at(-1)).toBe('GET /chat/conversations/c-1/messages?limit=20&cursor=a%20b')
    expect(messageIds()).toEqual(['m-1', 'm-2', 'm-3', 'm-4'])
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
    useTripStore().workspaces = [tripWorkspace('t-1')]
    useTripStore().currentId = 't-1'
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
    expect(chat.closedTrip).toMatchObject({ tripId: 't-1', here: true })
    expect(await chat.savePlace('a-1')).toBe(false)
    expect(keys).toHaveLength(1)
  })

  it('담는 중에 여행을 바꿔도 물은 여행에 담고, 바꾼 여행에는 담긴 것으로 보이지 않는다', async () => {
    const late = deferred()
    onAdd(() => late.promise)
    const saving = chat.savePlace('a-1')
    await tick()
    useTripStore().currentId = 't-2'
    expect(chat.placeState('a-1').state).toBe('ready')
    late.resolve(added())
    expect(await saving).toBe(true)
    expect(chat.placeState('a-1').state).toBe('ready')
    expect(calls.filter((call) => call.startsWith('POST /trips'))).toEqual(['POST /trips/t-1/places'])
  })

  it('여행 없음 대화에서는 고른 여행에 담고 대화는 그대로 둔다', async () => {
    onAdd(added)
    await chat.chooseTrip(null)
    expect(await chat.savePlace('a-1')).toBe(false)
    await chat.chooseSaveTrip('t-1')
    expect(await chat.savePlace('a-1', 't-1')).toBe(true)
    expect(chat.selectedTrip).toBeNull()
    expect(chat.placeState('a-1').state).toBe('saved')
    expect(chat.placeState('a-2').state).toBe('ready')
  })

  it('여행 없음 대화에서 고른 여행이 지워졌으면 카드에 알리고 다시 고르게 한다', async () => {
    onAdd(() => problem(404, 'RESOURCE_NOT_FOUND'))
    routes['GET /trips'] = () => json([tripWorkspace('t-2').trip])
    await chat.chooseTrip(null)
    await chat.savePlace('a-1', 't-1')
    expect(chat.placeState('a-1')).toEqual({ state: 'ready', error: '고른 여행이 지워졌어요. 담을 여행을 다시 골라 주세요.' })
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
