// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RecordPage from './RecordPage.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { DRAFT_STORAGE_KEY } from '@/domains/auth/stores/draftStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, usePinia } from '@/test/mountPage'

const USER = { id: 'user-a', loginId: 'a', nickname: 'A' }
const PLACES = [
  { id: 'p-sight', attractionId: 'a-sight', name: '유적지' },
  { id: 'p-food', attractionId: 'a-food', name: '국밥집' },
  { id: 'p-stay', attractionId: 'a-stay', name: '호텔' },
  // 이름에 '음식점'이 있어도 종류 코드로만 판단한다.
  { id: 'p-none', attractionId: null, name: '음식점 거리' },
]
// 종류 이름은 일부러 코드와 관계없는 글자로 둔다.
const TYPES = [
  { id: '1', code: '12', name: '가' },
  { id: '2', code: '39', name: '나' },
  { id: '3', code: '32', name: '다' },
]
const TYPE_OF: Record<string, string> = { 'a-sight': '1', 'a-food': '2', 'a-stay': '3' }
const EXPENSE = {
  id: 'e-1',
  tripId: 't-1',
  tripPlaceId: 'p-sight',
  placeName: '유적지',
  merchantName: null,
  receiptId: null,
  category: 'cafe',
  amount: 5000,
  spentOn: '2020-01-01',
  memo: '',
  createdAt: '2020-01-01T00:00:00Z',
  updatedAt: '2020-01-01T00:00:00Z',
  version: 0,
}

const router = createTestRouter({ record: RecordPage })
let page: Awaited<ReturnType<typeof mountPages>>
let saved: Array<Record<string, unknown>>
let keys: Array<string | null>
let attractionReply: (id: string) => Response | Promise<Response>
let saveReply: () => Response | null

function openTrip() {
  const trips = useTripStore()
  trips.setOwner(USER.id)
  trips.workspaces = [
    {
      trip: { id: 't-1', name: '경주', status: 'ONGOING', startDate: '2020-01-01', endDate: '2020-01-02', budget: null },
      places: PLACES.map((place, sortOrder) => ({ ...place, address: null, imageUrl: null, plannedCost: null, visitedOn: null, sortOrder })),
      removedPlaces: [],
      expenses: [{ ...EXPENSE }],
      budget: null,
    },
  ] as unknown as typeof trips.workspaces
  trips.currentId = 't-1'
}

beforeEach(() => {
  usePinia()
  sessionStorage.clear()
  Element.prototype.scrollIntoView = () => undefined
  saved = []
  keys = []
  saveReply = () => null
  attractionReply = (id) => json({ id, typeId: TYPE_OF[id] })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (init.method === 'POST' || init.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        saved.push(body)
        keys.push(new Headers(init.headers).get('Idempotency-Key'))
        return saveReply() ?? json({ ...EXPENSE, ...body, memo: '', id: init.method === 'POST' ? 'e-2' : 'e-1' })
      }
      if (url.endsWith('/attraction-types')) return json(TYPES)
      const attraction = url.match(/\/attractions\/([\w-]+)$/)
      if (attraction) return attractionReply(attraction[1])
      return json({ code: 'RESOURCE_NOT_FOUND' }, 404)
    }),
  )
  useAuthStore().user = USER
  setAccessToken('token')
  openTrip()
})

afterEach(() => {
  page.unmount()
  setAccessToken(null)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function press(text: string) {
  button(page.root, text).click()
  await settle()
}
async function openNew(path = '/record') {
  await router.push('/')
  page = await mountPages(router, path)
  await press('+1만')
  await press('다음')
}
const category = () => page.root.querySelector('.cats .selected')?.textContent?.trim()
const chip = async (text: string) => {
  button(page.root.querySelector('.cats')!, text).click()
  await settle()
}

describe('장소 종류에 맞춘 소비 유형 기본값', () => {
  it('음식점은 식사, 숙소는 숙박으로 맞추고, 분명하지 않은 종류는 기존 기본값으로 둔다', async () => {
    await openNew()
    expect(category()).toBe('입장·체험')
    await press('국밥집')
    expect(category()).toBe('식사')
    await press('호텔')
    expect(category()).toBe('숙박')
    await press('유적지')
    expect(category()).toBe('입장·체험')
    await press('음식점 거리')
    expect(category()).toBe('입장·체험')
    await press('국밥집')
    await press('기록하기')
    expect(saved).toMatchObject([{ tripPlaceId: 'p-food', category: 'food' }])
  })

  it('장소 상세에서 바로 들어와도 맞추고, 저절로 바뀐 유형은 작성한 내용으로 보지 않는다', async () => {
    await router.push('/')
    page = await mountPages(router, '/record?place=p-food')
    await router.push('/')
    expect(router.currentRoute.value.path).toBe('/')
    expect(page.overlay.textContent).toBe('')

    await router.push('/record?place=p-food')
    await settle()
    await press('+1만')
    await press('다음')
    expect(category()).toBe('식사')
  })

  it('직접 고른 유형은 장소를 바꿔도 그대로다', async () => {
    await openNew()
    await press('국밥집')
    await chip('카페')
    await press('호텔')
    expect(category()).toBe('카페')
    // 서버가 공통 비용을 유형으로 구분하므로 교통비만 유형을 맞추고, 장소로 돌아오면 고른 유형이 남아 있다.
    await press('교통비')
    expect(category()).toBe('교통')
    await press('유적지')
    expect(category()).toBe('카페')
    await press('여행 공통 비용')
    await chip('카페')
    button(page.root, '기타여행 공통 비용').click()
    await settle()
    expect(category()).toBe('카페')
  })

  it('장소가 빠져 선택이 지워져도 직접 고른 유형은 남는다', async () => {
    await openNew()
    await press('국밥집')
    await chip('쇼핑')
    saveReply = () => json({ code: 'INVALID_TRIP_PLACE' }, 400)
    await press('기록하기')
    expect(page.root.querySelector('.option.selected')).toBeNull()
    expect(category()).toBe('쇼핑')
    await press('호텔')
    expect(category()).toBe('쇼핑')
  })

  it.each([
    ['직접 고른', true, '카페'],
    ['저절로 정해진', false, '숙박'],
  ] as const)('되살린 작성 내용에서 %s 유형', async (_name, choose, expected) => {
    await openNew()
    await press('국밥집')
    if (choose) await chip('카페')
    window.dispatchEvent(new Event('pagehide'))
    page.unmount()
    usePinia()
    useAuthStore().user = USER
    openTrip()
    page = await mountPages(router, '/record?step=2')
    expect(category()).toBe(choose ? '카페' : '식사')
    await press('호텔')
    expect(category()).toBe(expected)
  })

  it('직접 골랐는지 모르는 이전 형식의 작성 내용은 유형을 바꾸지 않는다', async () => {
    await openNew()
    await press('국밥집')
    await chip('기타')
    window.dispatchEvent(new Event('pagehide'))
    const draft = JSON.parse(sessionStorage.getItem(DRAFT_STORAGE_KEY)!)
    delete draft.data.chosenCategory
    sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft))
    page.unmount()
    usePinia()
    useAuthStore().user = USER
    openTrip()
    page = await mountPages(router, '/record?step=2')
    await press('호텔')
    expect(category()).toBe('기타')
  })

  it('수정 화면을 열거나 장소를 바꿔도 기존 유형은 그대로다', async () => {
    await router.push('/')
    page = await mountPages(router, '/record?id=e-1')
    expect(category()).toBe('카페')
    await press('국밥집')
    expect(category()).toBe('카페')
    await press('수정 완료')
    expect(saved).toEqual([{ tripPlaceId: 'p-food' }])
  })

  it.each([
    ['사라진 관광지', () => json({ code: 'RESOURCE_NOT_FOUND' }, 404)],
    ['서버 오류', () => json({ code: 'INTERNAL_ERROR' }, 500)],
  ] as const)('종류를 알 수 없으면(%s) 기존 기본값으로 저장할 수 있다', async (_name, reply) => {
    attractionReply = reply
    await openNew()
    await press('국밥집')
    await press('기록하기')
    expect(saved).toMatchObject([{ category: 'admission' }])
  })
})

describe('장소 종류가 늦게 오는 경우', () => {
  let release: () => void
  beforeEach(() => {
    attractionReply = (id) =>
      new Promise((resolve) => {
        release = () => resolve(json({ id, typeId: TYPE_OF[id] }))
      })
  })

  it('기다리는 사이 직접 고르면 늦은 결과로 덮어쓰지 않는다', async () => {
    await openNew()
    await press('국밥집')
    await chip('쇼핑')
    release()
    await settle()
    expect(category()).toBe('쇼핑')
  })

  it('바로 저장하면 종류를 기다려 맞는 유형으로 보낸다', async () => {
    await openNew()
    await press('국밥집')
    await press('기록하기')
    expect(saved).toEqual([])
    release()
    await settle()
    expect(saved).toMatchObject([{ category: 'food' }])
  })

  it('너무 늦으면 지금 유형으로 보내고, 다시 보낼 때도 같은 본문과 멱등 키를 쓴다', async () => {
    await openNew()
    await press('국밥집')
    saveReply = () => json({ code: 'INTERNAL_ERROR' }, 500)
    button(page.root, '기록하기').click()
    await new Promise((resolve) => setTimeout(resolve, 2100))
    await settle()
    release()
    await settle()
    expect(category()).toBe('입장·체험')
    await press('기록하기')
    expect(saved).toHaveLength(2)
    expect(saved[1]).toEqual(saved[0])
    expect(keys[1]).toBe(keys[0])
  })
})
