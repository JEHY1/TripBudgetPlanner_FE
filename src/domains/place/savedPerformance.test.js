// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TabLayout from '@/app/layouts/TabLayout.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { useChatStore } from '@/domains/chat/stores/chatStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import BudgetPage from '@/pages/budget/BudgetPage.vue'
import HomePage from '@/pages/home/HomePage.vue'
import RecordPage from '@/pages/record/RecordPage.vue'
import ReportPage from '@/pages/report/ReportPage.vue'
import { setAccessToken } from '@/shared/api/client'
import { createMemoryHistory, createRouter } from 'vue-router'
import { problem, tripWorkspace } from '@/test/chatApi'
import { button, json, mountPages, settle, usePinia } from '@/test/mountPage'
import { PERFORMANCE_CREDIT, performanceDetail, savedPlace, serverBudget } from '@/test/performanceApi'
import { TOURAPI_ATTRIBUTION } from './attribution'
import { useSavedPlaces } from './composables/useSavedPlaces'
import { placeSheetQuery } from './placeSheet'

/** 관광지, 공연, 장소의 번호가 모두 7이다. */
const attraction = savedPlace(null, { id: 'tp-a', attractionId: '7', name: '일출봉', address: '성산읍', sortOrder: 1 })
const performance = savedPlace('7', { id: '7', name: '햄릿', plannedCost: 0, visitedOn: '2026-12-22' })

/** @type {Record<string, (init: any) => any>} */
let routes
/** @type {any[]} */
let sent
let calls
/** @type {any} */
let page
/** @type {any} */
let router

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T03:00:00Z') })
  usePinia()
  localStorage.clear()
  sessionStorage.clear()
  Element.prototype.scrollTo = () => undefined
  sent = []
  calls = []
  const budget = serverBudget([performance, attraction])
  routes = {
    'GET /trips/t-1/budget': () => json(budget, 200, { ETag: '"1"' }),
    'GET /performances/7': () => json(performanceDetail('7', {}, { name: '햄릿' })),
    'GET /notifications/unread-count': () => json({ unreadCount: 0 }),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init = {}) => {
      const call = `${init.method ?? 'GET'} ${new URL(url).pathname.replace('/api/v1', '')}`
      calls.push(call)
      if (init.body) sent.push({ call, body: JSON.parse(init.body) })
      return routes[call]?.(init) ?? problem(404, 'RESOURCE_NOT_FOUND')
    }),
  )
  useAuthStore().user = { id: 'user-a', loginId: 'a', nickname: 'A' }
  setAccessToken('token')
  const store = useTripStore()
  store.setOwner('user-a')
  store.workspaces = [
    { ...tripWorkspace('t-1', { startDate: '2026-12-22', endDate: '2026-12-26', status: 'ONGOING' }), places: [performance, attraction], budget },
  ]
  store.currentId = 't-1'
  const Blank = { render: () => null }
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/',
        component: TabLayout,
        children: [
          { path: '', name: 'home', component: HomePage },
          { path: 'report', name: 'report', component: ReportPage },
        ],
      },
      { path: '/budget', name: 'budget', component: BudgetPage },
      { path: '/record', name: 'record', component: RecordPage },
      { path: '/:rest(.*)', name: 'rest', component: Blank },
    ],
  })
})

afterEach(() => {
  page?.unmount()
  page = undefined
  setAccessToken(null)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function open(path) {
  page = await mountPages(router, path)
}
const rootText = () => page.root.textContent.replace(/\s+/g, ' ')
const sheetText = () => page.overlay.textContent.replace(/\s+/g, ' ')
const credits = () => [rootText().includes(TOURAPI_ATTRIBUTION), rootText().includes(PERFORMANCE_CREDIT)]

describe('번호를 섞지 않는다', () => {
  it('공연이나 장소의 번호를 관광지 번호로 쓰지 않는다', () => {
    const { places, savedIds } = useSavedPlaces()
    expect(places.value.map((place) => place.attraction.id)).toEqual([null, '7'])
    useTripStore().current.places = [performance]
    expect(savedIds.value.size).toBe(0)
  })

  it('공연과 관광지는 번호가 같아도 서로 다른 시트로 연다', () => {
    expect(placeSheetQuery(performance)).toEqual({ sheet: 'performance', id: '7' })
    expect(placeSheetQuery(attraction)).toEqual({ sheet: 'place', id: '7' })
    expect(placeSheetQuery({ attractionId: null, performanceId: null })).toBeNull()
  })

  it('챗봇은 번호가 같은 공연을 담은 관광지로 보지 않는다', () => {
    const chat = useChatStore()
    useTripStore().current.places = [performance]
    expect(chat.placeState('7').state).toBe('ready')
    useTripStore().current.places = [performance, attraction]
    expect(chat.placeState('7').state).toBe('saved')
  })

  it('번호가 같은 관광지를 담아도 공연을 밀어내지 않고, 본문은 전과 같다', async () => {
    useTripStore().current.places = [performance]
    const { performanceId: _none, ...oldShape } = attraction
    routes['POST /trips/t-1/places'] = () => json(oldShape, 201, { ETag: '"2"' })
    await useTripStore().addPlace('7', crypto.randomUUID())
    expect(sent[0].body).toEqual({ attractionId: '7' })
    expect(useTripStore().current.places.map(({ id, performanceId }) => [id, performanceId])).toEqual([
      ['7', '7'],
      ['tp-a', null],
    ])
  })

  it('필드가 없는 옛 서버의 장소와 이 기기에 저장한 장소도 읽는다', async () => {
    usePinia()
    useAuthStore().user = { id: 'user-a', loginId: 'a', nickname: 'A' }
    const { performanceId: _none, removedAt: _removed, ...oldLocal } = attraction
    localStorage.setItem(
      'enjoytrip:trip-data:v2:user-a',
      JSON.stringify({ currentId: 't-1', extras: { 't-1': { removedPlaces: [{ ...oldLocal, id: 'tp-old', attractionId: undefined }] } } }),
    )
    const { trip } = tripWorkspace('t-1')
    const { performanceId: _absent, ...oldServer } = attraction
    routes['GET /regions'] = () => json([])
    routes['GET /trips'] = () => json([trip])
    routes['GET /trips/t-1'] = () => json(trip)
    routes['GET /trips/t-1/places'] = () => json([oldServer])
    routes['GET /trips/t-1/expenses'] = () => json({ items: [], totalPages: 1 })
    const store = useTripStore()
    store.setOwner('user-a')
    await store.initialize('user-a')
    expect(store.current.places).toMatchObject([{ attractionId: '7', performanceId: null }])
    expect(store.current.removedPlaces).toMatchObject([{ id: 'tp-old', attractionId: null, performanceId: null }])
  })
})

describe('담은 공연이 나오는 화면', () => {
  it('홈: 사진이 있는 첫 장소를 대표 이미지로 쓴다', () => {
    const imageUrl = 'https://example.com/a.jpg'
    useTripStore().current.places = [performance, { ...attraction, imageUrl }]
    expect(useTripStore().heroImageUrl).toBe(imageUrl)
    useTripStore().current.places = [performance]
    expect(useTripStore().heroImageUrl).toBeNull()
  })

  it('홈: 공연은 공연 상세로, 관광지는 관광지 상세로 연다', async () => {
    await open('/')
    const openPlace = (index) => page.root.querySelectorAll('.places .thumb-btn')[index].click()
    openPlace(0)
    await settle()
    expect(router.currentRoute.value.query).toEqual({ sheet: 'performance', id: '7' })
    expect(sheetText()).toContain('햄릿')
    expect(sheetText()).toContain('전석 20,000원')
    expect(calls).not.toContain('GET /attractions/7')
    await router.replace('/')
    await settle()
    openPlace(1)
    await settle()
    expect(router.currentRoute.value.query).toEqual({ sheet: 'place', id: '7' })
    expect(sheetText()).toContain('일출봉')
  })

  it.each([
    ['섞여 있으면 둘 다', [performance, attraction], [true, true]],
    ['관광지만 있으면 관광정보만', [attraction], [true, false]],
    ['공연만 있으면 공연정보만', [performance], [false, true]],
  ])('홈: 출처는 %s 표시한다', async (_name, places, expected) => {
    useTripStore().current.places = places
    await open('/')
    expect(credits()).toEqual(expected)
  })

  it('기능이 꺼져 상세를 못 받아도 저장한 이름과 비용을 보여 주고 비용을 바꿀 수 있다', async () => {
    routes['GET /performances/7'] = () => problem(503, 'PRICE_SOURCE_UNAVAILABLE')
    await open('/?sheet=performance&id=7')
    expect(sheetText()).toContain('햄릿')
    expect(sheetText()).toContain('작은극장')
    expect(sheetText()).toContain('예상 비용 0원(무료)')
    expect(sheetText()).toContain('저장한 이름과 비용을 보여 드려요.')
    button(page.overlay, '바꾸기').click()
    await settle()
    expect(sheetText()).toContain('예매처에서 확인한 금액을 넣어 주세요.')
  })

  it('공연을 여행에서 뺄 수 있다', async () => {
    routes['DELETE /trips/t-1/places/7'] = () => new Response(null, { status: 204, headers: { ETag: '"2"' } })
    await open('/?sheet=performance&id=7')
    button(page.overlay, '내 여행에서 빼기').click()
    await settle()
    button(page.overlay, '여행에서 빼기').click()
    await settle()
    expect(calls).toContain('DELETE /trips/t-1/places/7')
    expect(useTripStore().current.places.map((place) => place.id)).toEqual(['tp-a'])
  })

  it('예산: 이름이 같은 공연과 관광지를 따로 보여 주고, 무료 0원을 미정으로 바꾸지 않는다', async () => {
    useTripStore().current.places = [performance, { ...attraction, name: '햄릿' }]
    routes['PUT /trips/t-1/places/7/budget'] = () => json(performance, 200, { ETag: '"2"' })
    await open('/budget')
    const rows = [...page.root.querySelectorAll('.alloc .row')].filter((row) => row.textContent.includes('햄릿'))
    expect(rows.map((row) => row.querySelector('.val').textContent)).toEqual(['0원', '미정'])
    expect(rootText()).toContain(PERFORMANCE_CREDIT)
    rows[0].click()
    await settle()
    expect(sheetText()).toContain('지금은 0원(무료)이에요')
    button(page.overlay, '저장').click()
    await settle()
    expect(sent).toEqual([{ call: 'PUT /trips/t-1/places/7/budget', body: { plannedCost: 0 } }])
  })

  it('소비 기록: 공연의 기본 분류는 입장료이고 관광지 종류를 찾지 않는다', async () => {
    await open('/record?place=7')
    button(page.root, '+1만').click()
    await settle()
    button(page.root, '다음').click()
    await settle()
    expect(page.root.querySelector('.cats .selected').textContent.trim()).toBe('입장·체험')
    expect(rootText()).toContain(PERFORMANCE_CREDIT)
    expect(calls.filter((call) => call.includes('/attractions/'))).toEqual([])
  })

  it('리포트: 방문한 공연을 누르면 공연 상세를 연다', async () => {
    await open('/report')
    const chip = page.root.querySelector('.visit-chip')
    expect(chip.textContent).toContain('햄릿')
    chip.click()
    await settle()
    expect(router.currentRoute.value.query).toEqual({ sheet: 'performance', id: '7' })
    expect(rootText()).toContain(PERFORMANCE_CREDIT)
  })
})
