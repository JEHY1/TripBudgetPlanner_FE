import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { ApiError, setAccessToken } from '@/shared/api/client'
import { getAttraction } from '@/domains/trip/api'
import {
  ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE,
  ATTRACTION_UNAVAILABLE_MESSAGE,
  classifyAddPlaceNotFound,
  isAttractionGoneError,
} from './unavailable'
import type { TripDto } from '@/domains/trip/api'
import { useAttractionCatalogStore } from './stores/attractionCatalogStore'
import { useSavedPlaces } from './composables/useSavedPlaces'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import PlaceDetailSheet from './components/PlaceDetailSheet.vue'

const notFound = () =>
  new Response(JSON.stringify({ code: 'RESOURCE_NOT_FOUND', status: 404 }), {
    status: 404,
    headers: { 'Content-Type': 'application/problem+json' },
  })

beforeEach(() => setActivePinia(createPinia()))
afterEach(() => {
  setAccessToken(null)
  vi.unstubAllGlobals()
})

describe('비활성 관광지 404(D14)', () => {
  it('상세 조회 404 RESOURCE_NOT_FOUND를 ApiError로 올린다', async () => {
    setAccessToken('access-token')
    vi.stubGlobal('fetch', vi.fn(async () => notFound()))
    const failure = await getAttraction('a-1').catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ApiError)
    expect((failure as ApiError).code).toBe('RESOURCE_NOT_FOUND')
    expect(isAttractionGoneError(failure)).toBe(true)
  })

  it('404가 아닌 오류는 비활성으로 보지 않는다', () => {
    expect(isAttractionGoneError(new ApiError(500, 'INTERNAL'))).toBe(false)
    expect(isAttractionGoneError(new Error('x'))).toBe(false)
  })

  it('담기 404는 여행 목록 재조회에 성공하고 여행이 남아 있을 때만 관광지 비활성으로 본다', () => {
    const error = new ApiError(404, 'RESOURCE_NOT_FOUND')
    expect(classifyAddPlaceNotFound(error, { tripListRefreshed: true, tripStillListed: true })).toBe('attraction-gone')
    expect(classifyAddPlaceNotFound(error, { tripListRefreshed: true, tripStillListed: false })).toBe('trip-gone')
    expect(classifyAddPlaceNotFound(new ApiError(409, 'TRIP_COMPLETED'), { tripListRefreshed: true, tripStillListed: true })).toBe(null)
  })

  it('담기 404 뒤 여행 목록 재조회에 실패하면 원인을 알 수 없음(unknown)으로 본다', () => {
    const error = new ApiError(404, 'RESOURCE_NOT_FOUND')
    // 재조회 실패 시 목록이 예전 그대로라 여행이 남아 있어 보여도 비활성으로 단정하지 않는다.
    expect(classifyAddPlaceNotFound(error, { tripListRefreshed: false, tripStillListed: true })).toBe('unknown')
    expect(classifyAddPlaceNotFound(error, { tripListRefreshed: false, tripStillListed: false })).toBe('unknown')
    expect(ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE).toContain('다시 시도')
    expect(ADD_PLACE_UNKNOWN_NOT_FOUND_MESSAGE).not.toContain('더 이상 제공되지 않는')
  })

  it('비활성 표시는 목록 새로고침 신호(revision)를 올리고 다시 검색되면 풀린다', () => {
    const catalog = useAttractionCatalogStore()
    catalog.markUnavailable('a-1')
    expect(catalog.isUnavailable('a-1')).toBe(true)
    expect(catalog.revision).toBe(1)
    catalog.syncWithResults(['a-2'])
    expect(catalog.isUnavailable('a-1')).toBe(true)
    catalog.syncWithResults(['a-1'])
    expect(catalog.isUnavailable('a-1')).toBe(false)
  })

  it('관광지 상세 시트가 404를 받으면 비활성으로 표시해 목록을 새로 불러오게 한다', async () => {
    setAccessToken('access-token')
    const fetchMock = vi.fn(async (_url: string) => notFound())
    vi.stubGlobal('fetch', fetchMock)
    const pinia = createPinia()
    setActivePinia(pinia)
    const app = createSSRApp({ render: () => h(PlaceDetailSheet, { attractionId: 'gone-1' }) })
    app.use(pinia)
    await renderToString(app)
    await vi.waitFor(() => expect(useAttractionCatalogStore().isUnavailable('gone-1')).toBe(true))
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/attractions\/gone-1$/)
    expect(ATTRACTION_UNAVAILABLE_MESSAGE).toContain('더 이상 제공되지 않는 관광지')
  })

  it('담은 장소는 상세를 다시 조회하지 않고 스냅샷을 그대로 보여 준다', async () => {
    setAccessToken('access-token')
    const fetchMock = vi.fn(async (_url: string) => notFound())
    vi.stubGlobal('fetch', fetchMock)
    const pinia = createPinia()
    setActivePinia(pinia)
    const trips = useTripStore()
    trips.current.places.push({
      id: 'tp-1',
      attractionId: 'gone-1',
      performanceId: null,
      name: '저장 당시 이름',
      address: '저장 당시 주소',
      imageUrl: null,
      plannedCost: null,
      visitedOn: null,
      sortOrder: 0,
    })
    const app = createSSRApp({ render: () => h(PlaceDetailSheet, { attractionId: 'gone-1' }) })
    app.use(pinia)
    // BottomSheet는 Teleport로 그려지므로 SSR 컨텍스트의 teleports에서 본문을 읽는다.
    const ctx: { teleports?: Record<string, string> } = {}
    await renderToString(app, ctx)
    const html = Object.values(ctx.teleports ?? {}).join('')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(html).toContain('저장 당시 주소')
    expect(html).toContain('관광정보 출처: 한국관광공사(TourAPI)')
    expect(useAttractionCatalogStore().isUnavailable('gone-1')).toBe(false)
    const { places } = useSavedPlaces()
    expect(places.value[0]?.attraction.name).toBe('저장 당시 이름')
  })
})

const tripDto: TripDto = {
  id: 'trip-1',
  name: '여행',
  regionId: null,
  startDate: '2026-12-20',
  endDate: '2026-12-22',
  budget: null,
  initialBudget: null,
  status: 'PLANNING',
  completedAt: null,
  version: 3,
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

async function addPlaceWith(tripsResponse: () => Response) {
  setAccessToken('access-token')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/trips/trip-1/places') && init?.method === 'POST') return notFound()
      if (/\/trips\?page=/.test(url)) return tripsResponse()
      return json({})
    }),
  )
  const trips = useTripStore()
  trips.setOwner('user-1')
  trips.workspaces.push({
    trip: { ...tripDto, region: null },
    places: [],
    removedPlaces: [],
    expenses: [],
    expensesError: null,
    pendingLocalExpenses: [],
    budget: null,
    budgetError: null,
  } as unknown as (typeof trips.workspaces)[number])
  trips.currentId = 'trip-1'
  const failure = await trips.addPlace('gone-1', crypto.randomUUID()).catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(ApiError)
  return { trips, failure }
}

describe('담기 404 뒤 여행 목록 재조회', () => {
  it('재조회에 성공하면 원인을 판단할 수 있다(비활성 관광지)', async () => {
    const { trips, failure } = await addPlaceWith(() => json([tripDto]))
    expect(trips.isTripListUnverifiedAfter(failure)).toBe(false)
    expect(
      classifyAddPlaceNotFound(failure, {
        tripListRefreshed: !trips.isTripListUnverifiedAfter(failure),
        tripStillListed: trips.trips.some((t) => t.id === 'trip-1'),
      }),
    ).toBe('attraction-gone')
  })

  it('재조회에 실패하면 원인을 알 수 없음으로 표시해 비활성으로 판정하지 않는다', async () => {
    const { trips, failure } = await addPlaceWith(() => new Response(null, { status: 503 }))
    expect(trips.isTripListUnverifiedAfter(failure)).toBe(true)
    // 실패 전 목록이 그대로 남아 있어도 unknown이다.
    expect(trips.trips.some((t) => t.id === 'trip-1')).toBe(true)
    expect(
      classifyAddPlaceNotFound(failure, {
        tripListRefreshed: !trips.isTripListUnverifiedAfter(failure),
        tripStillListed: true,
      }),
    ).toBe('unknown')
  })
})
