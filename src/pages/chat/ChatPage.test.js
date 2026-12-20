// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChatPage from './ChatPage.vue'
import ChatHistoryPage from './ChatHistoryPage.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useChatStore } from '@/domains/chat/stores/chatStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, usePinia } from '@/test/mountPage'
import {
  chatAnswer,
  chatCard,
  chatConversation,
  chatMessage,
  chatStatus,
  deferred,
  problem,
  tripWorkspace,
} from '@/test/chatApi'

const GUIDE_SEEN = 'enjoytrip:chat-guide:v1:user-a'
let routes
let sent
let page
let router

beforeEach(() => {
  usePinia()
  localStorage.clear()
  sessionStorage.clear()
  localStorage.setItem(GUIDE_SEEN, '1')
  sent = []
  routes = { 'GET /chat/status': () => json(chatStatus()) }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      const path = url.replace(/^.*\/api\/v1/, '').replace(/\?.*$/, '')
      const call = `${init.method} ${path}`
      if (init.method === 'POST') sent.push({ path, body: JSON.parse(init.body) })
      return routes[call] ? routes[call]() : problem(404, 'RESOURCE_NOT_FOUND')
    }),
  )
  useAuthStore().user = { id: 'user-a', loginId: 'a', nickname: 'A' }
  setAccessToken('token')
  const trips = useTripStore()
  trips.setOwner('user-a')
  trips.workspaces = [tripWorkspace('t-1'), tripWorkspace('t-2', { status: 'COMPLETED' })]
  trips.currentId = 't-1'
})

afterEach(() => {
  useChatStore().reset()
  page?.unmount()
  page = undefined
  setAccessToken(null)
  vi.unstubAllGlobals()
})

async function open(path = '/chat') {
  router = createTestRouter({ chat: ChatPage, 'chat-history': ChatHistoryPage })
  page = await mountPages(router, path)
  return page
}
const root = () => page.root
const overlay = () => page.overlay
const composer = () => root().querySelector('textarea')
const questions = () => sent.filter((item) => item.path === '/chat/messages').map((item) => item.body.message)

async function write(text) {
  composer().value = text
  composer().dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}
function pressEnter(init = {}) {
  composer().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }))
}
async function askAndGet(response, text = '질문') {
  routes['POST /chat/messages'] = response
  await write(text)
  pressEnter()
  await settle()
}

describe('질문 입력', () => {
  it('Enter를 여러 번, 길게 눌러도 한 번만 보내고 입력칸을 비운다', async () => {
    await open()
    routes['POST /chat/messages'] = () => deferred().promise
    await write('  제주 축제  ')
    pressEnter({ repeat: true })
    pressEnter()
    pressEnter()
    button(root(), '').form?.requestSubmit()
    await settle()
    expect(questions()).toEqual(['제주 축제'])
    expect(composer().value).toBe('')
    expect(root().textContent).toContain('답을 찾고 있어요.')
  })

  it('한글을 조합하는 중의 Enter와 Shift+Enter로는 보내지 않는다', async () => {
    await open()
    await write('제주')
    pressEnter({ isComposing: true })
    pressEnter({ keyCode: 229 })
    pressEnter({ shiftKey: true })
    await settle()
    expect(questions()).toEqual([])
    expect(composer().value).toBe('제주')
  })

  it('빠른 질문은 글을 그대로 보내고, 여행이 필요한 것은 여행을 골랐을 때만 보인다', async () => {
    await open()
    routes['POST /chat/messages'] = () => chatAnswer('c-1', chatMessage('m-1'))
    button(root(), '비 오면 어디 가면 좋아요?').click()
    await settle()
    expect(questions()).toEqual(['비 오면 어디 가면 좋아요?'])
    await useChatStore().chooseTrip(null)
    await settle()
    expect(root().textContent).not.toContain('비 오면 어디 가면 좋아요?')
    expect(root().textContent).toContain('예산은 어떻게 정해요?')
  })
})

describe('답 표시', () => {
  it('HTML과 마크다운이 든 글을 일반 텍스트로만 그린다', async () => {
    const evil = '<img src=x onerror="alert(1)"><script>alert(2)</script> **굵게** [링크](https://evil.test)\n둘째 줄'
    await open()
    await askAndGet(
      () => chatAnswer('c-1', chatMessage('m-1', { question: evil, answer: evil, places: [chatCard('a-1', { reason: evil })] })),
      evil,
    )
    for (const selector of ['.question', '.bubble', '.reason']) {
      expect(root().querySelector(selector).textContent).toContain(evil)
    }
    expect(root().querySelector('.scroller img, .scroller script, .scroller a, .scroller strong')).toBeNull()

    routes['GET /chat/conversations'] = () => json({ items: [chatConversation('c-1', { title: evil })], nextCursor: null })
    await router.push('/chat/history')
    await settle()
    expect(root().querySelector('.open b').textContent).toBe(evil)
    expect(root().querySelector('.list img, .list script')).toBeNull()
  })

  it('아는 안내만 쉬운 말로 보여 주고 모르는 코드는 무시한다', async () => {
    await open()
    const notices = ['WEATHER_UNAVAILABLE', 'WEATHER_OUT_OF_RANGE', 'EVENT_PERIOD_UNKNOWN', 'PLACES_REMOVED', 'NEW_CODE', 'constructor']
    await askAndGet(() => chatAnswer('c-1', chatMessage('m-1', { notices })))
    expect(root().querySelectorAll('.notices li')).toHaveLength(4)
    expect(root().textContent).not.toMatch(/WEATHER_|NEW_CODE|constructor/)
  })

  it('축제의 기간과 상태를 구분하고, 출처와 발표 시각을 보여 준다', async () => {
    await open()
    const festival = (id, eventStatus, start, end) => chatCard(id, { eventStatus, eventStartDate: start, eventEndDate: end })
    await askAndGet(() =>
      chatAnswer(
        'c-1',
        chatMessage('m-1', {
          places: [
            festival('a-1', 'UPCOMING', '2026-12-24', '2027-01-03'),
            festival('a-2', 'ONGOING', '2026-12-01', null),
            festival('a-3', 'ENDED', '2025-12-01', '2025-12-01'),
            festival('a-4', 'UNKNOWN', null, null),
            chatCard('a-5'),
          ],
          sources: [
            { code: 'KTO_TOURAPI', label: '관광정보 출처: 한국관광공사(TourAPI)', issuedAt: null },
            { code: 'KMA_SHORT_TERM', label: '날씨 출처: 기상청 단기예보', issuedAt: '2026-12-21T05:00:00Z' },
          ],
        }),
      ),
    )
    const festivals = [...root().querySelectorAll('.festival')].map((item) => item.textContent.trim().replace(/\s+/g, ' '))
    expect(festivals).toEqual([
      '열릴 예정 2026.12.24 – 2027.1.3',
      '진행 중 2026.12.1부터',
      '끝난 축제 2025.12.1',
      '기간 확인 필요 기간을 알 수 없어요',
    ])
    const sources = [...root().querySelectorAll('.sources p')].map((item) => item.textContent)
    expect(sources[0]).toBe('관광정보 출처: 한국관광공사(TourAPI)')
    expect(sources[1]).toMatch(/^날씨 출처: 기상청 단기예보 · 12월 21일 14:00 발표$/)
    expect(sources).toHaveLength(2)
  })

  it('새 답은 낭독기에 알리고, 지난 대화를 열 때는 읽지 않는다', async () => {
    await open()
    const live = () => root().querySelector('[aria-live]').textContent
    routes['GET /chat/conversations/c-5/messages'] = () => json({ items: [chatMessage('m-5')], nextCursor: null })
    await useChatStore().openConversation(chatConversation('c-5'))
    await settle()
    expect(root().textContent).toContain('답 m-5')
    expect(live()).toBe('')
    expect(root().querySelector('.bubble').closest('[aria-live], [role="log"], [role="status"]')).toBeNull()
    await askAndGet(() => chatAnswer('c-5', chatMessage('m-6', { places: [chatCard('a-1')] })))
    expect(live()).toBe('답이 도착했어요. 답 m-6 추천 장소 1곳이 있어요.')
  })
})

describe('쓸 수 없을 때', () => {
  it.each([
    ['꺼짐', { available: false, unavailableReason: 'NOT_CONFIGURED' }, '지금은 여행 도우미가 쉬고 있어요'],
    ['서비스 한도', { available: false, unavailableReason: 'SERVICE_LIMIT_REACHED' }, '오늘은 여행 도우미 이용이 모두 끝났어요'],
    ['모르는 이유', { available: false, unavailableReason: 'SOMETHING_NEW' }, '지금은 여행 도우미가 쉬고 있어요'],
    ['내 한도', { usage: { dailyLimit: 30, remaining: 0, resetsAt: '2099-01-01T15:00:00Z' } }, '오늘 물어볼 수 있는 횟수를 모두 썼어요'],
  ])('%s: 입력을 막고 이유를 알리며 지난 대화는 보고 지울 수 있다', async (_name, over, text) => {
    routes['GET /chat/status'] = () => json(chatStatus(over))
    let items = [chatConversation('c-1')]
    routes['GET /chat/conversations'] = () => json({ items, nextCursor: null })
    routes['DELETE /chat/conversations/c-1'] = () => {
      items = []
      return new Response(null, { status: 204 })
    }
    await open()
    expect(root().querySelector('.blocked').textContent).toContain(text)
    expect(composer().disabled).toBe(true)
    expect(root().textContent).not.toMatch(/NOT_CONFIGURED|SOMETHING_NEW|SERVICE_LIMIT/)

    root().querySelector('[aria-label="지난 대화"]').click()
    await settle()
    root().querySelector('.remove').click()
    await settle()
    button(overlay(), '지우기').click()
    await settle()
    expect(root().textContent).toContain('아직 나눈 대화가 없어요.')
  })

  it('백엔드에 챗봇이 아직 없으면(404) 준비 중이라고 알리고 다시 확인할 수 있다', async () => {
    delete routes['GET /chat/status']
    await open()
    expect(root().textContent).toContain('여행 도우미는 아직 준비 중이에요')
    expect(composer().disabled).toBe(true)
    routes['GET /chat/status'] = () => json(chatStatus())
    button(root(), '다시 시도').click()
    await settle()
    expect(composer().disabled).toBe(false)
  })

  it.each([
    ['연결 오류', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['JSON이 아닌 응답', () => new Response('<!doctype html>', { status: 200 })],
  ])('상태 조회가 %s면 쓸 수 없다고 안내한다', async (_name, response) => {
    routes['GET /chat/status'] = response
    await open()
    expect(root().textContent).toContain('지금은 여행 도우미를 쓸 수 없어요')
  })

  it.each([
    [429, 'CHAT_DAILY_LIMIT_EXCEEDED', '오늘 물어볼 수 있는 횟수를 모두 썼어요'],
    [429, 'CHAT_SERVICE_LIMIT_EXCEEDED', '오늘은 여행 도우미 이용이 모두 끝났어요'],
    [503, 'CHAT_BUSY', '지금 질문이 많이 몰렸어요'],
    [503, 'CHAT_UNAVAILABLE', '지금은 여행 도우미를 쓸 수 없어요'],
    [409, 'CHAT_IN_PROGRESS', '먼저 보낸 다른 질문에 답하고 있어요'],
    [504, 'CHAT_TIMEOUT', 'AI가 제시간에 답을 만들지 못했어요'],
    [502, 'CHAT_AI_ERROR', 'AI가 답을 만들지 못했어요'],
    [400, 'BRAND_NEW_ERROR', '답을 받지 못했어요'],
  ])('%i %s 오류를 쉬운 말로 알리고 질문을 고쳐 쓸 수 있다', async (status, code, text) => {
    await open()
    await askAndGet(() => problem(status, code), '처음 질문')
    expect(root().querySelector('.failed [role="alert"]').textContent).toContain(text)
    expect(root().textContent).not.toContain(code)
    button(root(), '질문 고치기').click()
    await settle()
    expect(composer().value).toBe('처음 질문')
    expect(root().querySelector('.failed')).toBeNull()
  })
})

describe('처음 안내', () => {
  it('처음 한 번 보여 주고, 초점을 가두고, 대화 중에도 다시 볼 수 있다', async () => {
    localStorage.removeItem(GUIDE_SEEN)
    await open()
    const dialog = overlay().querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('지출 내역과 메모는 보내지 않아요')
    expect(dialog.textContent).toContain('30일')
    expect(dialog.contains(document.activeElement)).toBe(true)
    const buttons = [...dialog.querySelectorAll('button')]
    buttons.at(-1).focus()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }))
    expect(document.activeElement).toBe(buttons[0])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true }))
    expect(document.activeElement).toBe(buttons.at(-1))
    button(overlay(), '확인했어요').click()
    await settle()
    expect(localStorage.getItem(GUIDE_SEEN)).toBe('1')

    const info = root().querySelector('[aria-label="이용 안내"]')
    info.focus()
    info.click()
    await settle()
    expect(overlay().querySelector('[role="dialog"]')).not.toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await settle()
    expect(overlay().querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(info)
  })
})

describe('카드 담기', () => {
  const place = { id: 'p-1', attractionId: 'a-1', name: '장소 a-1', address: null, imageUrl: null, plannedCost: null, visitedOn: null, sortOrder: 0, removedAt: null }
  const saves = () => sent.filter((item) => item.path.endsWith('/places'))

  beforeEach(() => {
    routes['POST /trips/t-1/places'] = () => json(place, 201, { ETag: '"2"' })
  })

  it('두 번 눌러도 한 번만 담고 담긴 상태로 바뀐다', async () => {
    await open()
    await askAndGet(() => chatAnswer('c-1', chatMessage('m-1', { places: [chatCard('a-1')] })))
    const add = root().querySelector('.add')
    add.click()
    add.click()
    await settle()
    expect(saves()).toEqual([{ path: '/trips/t-1/places', body: { attractionId: 'a-1' } }])
    expect(root().querySelector('.add').textContent).toContain('담겨 있어요')
  })

  it('여행을 고르지 않았으면 먼저 고르게 하고, 결산이 끝난 여행은 고를 수 없다', async () => {
    await open()
    await useChatStore().chooseTrip(null)
    await askAndGet(() => chatAnswer('c-1', chatMessage('m-1', { places: [chatCard('a-1')] })))
    root().querySelector('.add').click()
    await settle()
    expect(saves()).toEqual([])
    expect(overlay().textContent).toContain('어느 여행에 담을까요?')
    expect(button(overlay(), '여행 t-2').disabled).toBe(true)
    button(overlay(), '여행 t-1').click()
    await settle()
    expect(saves()).toHaveLength(1)
    expect(root().textContent).toContain('여행 t-1 기준')
  })

  it('만든 여행이 없으면 여행 만들기로 안내한다', async () => {
    useTripStore().workspaces = []
    useTripStore().currentId = ''
    await open()
    await askAndGet(() => chatAnswer('c-1', chatMessage('m-1', { places: [chatCard('a-1')] })))
    expect(sent[0].body.tripId).toBeNull()
    root().querySelector('.add').click()
    await settle()
    expect(overlay().textContent).toContain('아직 만든 여행이 없어요')
    button(overlay(), '새 여행 만들기').click()
    await settle()
    expect(router.currentRoute.value.path).toBe('/trips/new')
  })

  it('결산이 끝난 여행이면 담을 수 없다고 알린다', async () => {
    useTripStore().current.trip.status = 'COMPLETED'
    await open()
    await askAndGet(() => chatAnswer('c-1', chatMessage('m-1', { places: [chatCard('a-1')] })))
    root().querySelector('.add').click()
    await settle()
    expect(saves()).toEqual([])
    expect(root().textContent).toContain('결산이 끝난 여행에는 장소를 담을 수 없어요.')
  })
})

describe('지난 대화', () => {
  it('목록, 지난 메시지의 실패를 각각 알리고 다시 시도할 수 있다', async () => {
    routes['GET /chat/conversations'] = () => problem(500, 'INTERNAL')
    await open('/chat/history')
    expect(root().querySelector('[role="alert"]').textContent).toContain('지난 대화를 불러오지 못했어요.')
    routes['GET /chat/conversations'] = () => json({ items: [chatConversation('c-1')], nextCursor: null })
    button(root(), '다시 시도').click()
    await settle()
    routes['GET /chat/conversations/c-1/messages'] = () => problem(500, 'INTERNAL')
    button(root(), '대화 c-1').click()
    await settle()
    expect(root().querySelector('[role="alert"]').textContent).toContain('대화를 불러오지 못했어요.')
    routes['GET /chat/conversations/c-1/messages'] = () => json({ items: [chatMessage('m-1')], nextCursor: null })
    button(root(), '다시 시도').click()
    await settle()
    expect(root().textContent).toContain('답 m-1')
  })

  it('되돌릴 수 없음을 확인한 뒤에만 모두 지운다', async () => {
    let deleted = 0
    routes['GET /chat/conversations'] = () => json({ items: [chatConversation('c-1')], nextCursor: null })
    routes['DELETE /chat/conversations'] = () => {
      deleted++
      return new Response(null, { status: 204 })
    }
    await open('/chat/history')
    button(root(), '모두 지우기').click()
    await settle()
    expect(overlay().textContent).toContain('되돌릴 수 없어요')
    button(overlay(), '취소').click()
    await settle()
    expect(deleted).toBe(0)
    button(root(), '모두 지우기').click()
    await settle()
    button(overlay(), '모두 지우기').click()
    await settle()
    expect(deleted).toBe(1)
    expect(root().textContent).toContain('아직 나눈 대화가 없어요.')
    expect(root().querySelector('.list').contains(document.activeElement)).toBe(true)
  })

  it('답을 기다리는 첫 질문이 있으면 모두 지울 때 함께 지워진다고 알리고, 돌아온 화면에 오류를 남기지 않는다', async () => {
    let finish = () => undefined
    routes['GET /chat/conversations'] = () => json({ items: [chatConversation('c-1')], nextCursor: null })
    routes['DELETE /chat/conversations'] = () => new Response(null, { status: 204 })
    routes['POST /chat/messages'] = () => new Promise((resolve) => (finish = resolve))
    await open('/chat')
    button(root(), '예산은 어떻게 정해요?').click()
    await settle()
    root().querySelector('[aria-label="지난 대화"]').click()
    await settle()
    button(root(), '모두 지우기').click()
    await settle()
    expect(overlay().textContent).toContain('아직 답을 받지 못한 질문도 함께 지워져서')
    button(overlay(), '모두 지우기').click()
    await settle()
    finish(problem(404, 'RESOURCE_NOT_FOUND', {}, { errors: [{ field: 'conversationId', code: 'NOT_FOUND' }] }))
    root().querySelector('[aria-label="뒤로"]').click()
    await settle()
    expect(composer()).not.toBeNull()
    expect(root().querySelector('[role="alert"]')).toBeNull()
    expect(root().querySelector('.pending')).toBeNull()
  })

  it('다른 곳에서 대화를 지워 답이 없으면 오류가 아닌 안내로 보여 준다', async () => {
    routes['POST /chat/messages'] = () =>
      problem(404, 'RESOURCE_NOT_FOUND', {}, { errors: [{ field: 'conversationId', code: 'NOT_FOUND' }] })
    await open('/chat')
    button(root(), '예산은 어떻게 정해요?').click()
    await settle()
    expect(root().querySelector('.pending [role="status"]').textContent).toContain('대화가 지워져서')
    expect(root().querySelector('.pending [role="alert"]')).toBeNull()
  })
})
