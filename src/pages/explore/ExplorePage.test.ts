// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ExplorePage from './ExplorePage.vue'
import exploreSource from './ExplorePage.vue?raw'
import tabLayoutSource from '@/app/layouts/TabLayout.vue?raw'
import { useAttractionCatalogStore } from '@/domains/place/stores/attractionCatalogStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { button, createTestRouter, json, mountPages, settle, type, usePinia } from '@/test/mountPage'

const TOTAL = 253
const regions = [
  { id: '1', code: '1', name: '서울특별시', parentId: null },
  { id: '17', code: '39', name: '제주특별자치도', parentId: null },
]
const places = Array.from({ length: TOTAL }, (_, index) => ({
  id: `a-${index + 1}`,
  externalContentId: String(index + 1),
  name: `장소 ${index + 1}`,
  description: null,
  regionId: '17',
  typeId: '12',
  address: null,
  imageUrl: null,
}))

let requests: URL[] = []
let failPage: number | null = null
let page: Awaited<ReturnType<typeof mountPages>> | undefined

beforeEach(() => {
  usePinia()
  requests = []
  failPage = null
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://localhost')
      if (url.pathname.endsWith('/attraction-types')) return json([{ id: '12', code: '12', name: '관광지' }])
      if (!url.pathname.endsWith('/attractions')) return json(regions)
      requests.push(url)
      const index = Number(url.searchParams.get('page'))
      if (index === failPage) return json({ code: 'INTERNAL' }, 500)
      const found = places.filter((item) => item.name.includes(url.searchParams.get('keyword') ?? ''))
      return json({
        items: found.slice(index * 100, index * 100 + 100),
        page: index,
        size: 100,
        totalElements: found.length,
        totalPages: Math.ceil(found.length / 100),
      })
    }),
  )
  // 라우터 가드가 여행과 지역을 이미 불러온 뒤 탐색에 들어온 상태
  const trips = useTripStore()
  trips.regions = regions
  trips.workspaces = [
    { trip: { id: 't-1', name: '제주 여행', regionId: '17', status: 'PLANNING' }, places: [], expenses: [] },
  ] as unknown as typeof trips.workspaces
  trips.currentId = 't-1'
})

afterEach(() => {
  page?.unmount()
  page = undefined
  vi.unstubAllGlobals()
})

async function open() {
  page = await mountPages(createTestRouter({ explore: ExplorePage }), '/explore')
  const { root } = page
  return {
    root,
    cards: () => [...root.querySelectorAll('.list > *')].filter((item) => /장소 \d+/.test(item.textContent ?? '')).length,
    count: () => root.querySelector('.count')?.textContent,
    alert: () => root.querySelector('[role="alert"]')?.textContent ?? null,
  }
}

describe('탐색 목록', () => {
  it('첫 진입에서 여행의 대표 지역 목록을 한 번 바로 불러온다', async () => {
    const { root } = await open()
    expect(requests).toHaveLength(1)
    expect(requests[0].searchParams.get('regionId')).toBe('17')
    expect(requests[0].searchParams.get('page')).toBe('0')
    expect(root.querySelector('.region[aria-selected="true"]')?.textContent?.trim()).toBe('제주')
  })

  it('통합 지역은 짧은 이름으로 보여 주고, 여행의 예전 지역이 목록에 없으면 첫 지역을 연다', async () => {
    const trips = useTripStore()
    trips.regions = [...regions, { id: '16', code: '38', name: '전남광주통합특별시', parentId: null }]
    trips.workspaces[0].trip.regionId = '5'
    const { root } = await open()
    expect([...root.querySelectorAll('.region')].map((tab) => tab.textContent?.trim())).toEqual(['서울', '제주', '전남광주'])
    expect(root.querySelector('.region[aria-selected="true"]')?.textContent?.trim()).toBe('서울')
    expect(requests.map((url) => url.searchParams.get('regionId'))).toEqual(['1'])
  })

  it('받은 개수가 아니라 서버의 전체 수를 보여 주고, 끝까지 이어 불러온다', async () => {
    const { root, cards, count } = await open()
    expect(count()).toBe('253곳')
    expect(cards()).toBe(100)

    button(root, '더 보기 (100 / 253)').click()
    await settle()
    button(root, '더 보기 (200 / 253)').click()
    await settle()

    expect(cards()).toBe(253)
    expect(requests.map((url) => url.searchParams.get('page'))).toEqual(['0', '1', '2'])
    expect(root.textContent).not.toContain('더 보기')
  })

  it('이어 불러오기에 실패하면 받은 목록을 남기고 같은 페이지를 다시 부른다', async () => {
    const { root, cards, alert } = await open()
    failPage = 1
    button(root, '더 보기').click()
    await settle()
    expect(cards()).toBe(100)
    expect(alert()).toContain('불러오지 못했어요')

    failPage = null
    button(root, '더 보기').click()
    await settle()
    expect(cards()).toBe(200)
    expect(alert()).toBeNull()
  })

  it('첫 목록을 불러오지 못하면 0곳이 아니라 오류와 다시 시도를 보여 준다', async () => {
    failPage = 0
    const { root, count } = await open()
    expect(count()).toBeUndefined()
    expect(root.textContent).not.toContain('찾는 장소가 보이지 않나요?')

    failPage = null
    button(root, '다시 시도').click()
    await settle()
    expect(count()).toBe('253곳')
  })

  it('검색 결과가 없을 때만 빈 안내를 보여 준다', async () => {
    const { root, count } = await open()
    expect(root.textContent).not.toContain('찾는 장소가 보이지 않나요?')
    type(root.querySelector('input[type="search"]')!, '없는 이름')
    await settle()
    expect(count()).toBe('0곳')
    expect(root.textContent).toContain('찾는 장소가 보이지 않나요?')
  })

  it('지역 줄은 가로로 스크롤되고 이름이 줄바꿈되지 않는다', () => {
    const style = (selector: string) => exploreSource.split(`\n${selector} {`)[1].split('}')[0]
    expect(style('.regions')).toContain('overflow-x: auto')
    expect(style('.region')).toContain('flex: none')
    expect(style('.region')).toContain('white-space: nowrap')
  })

  it('받은 목록을 상세 시트가 바로 쓸 수 있게 기억한다', async () => {
    await open()
    expect(useAttractionCatalogStore().listedAttraction('a-1')?.name).toBe('장소 1')
  })

  it('시트를 열어도 목록 아래 여백을 바꾸지 않는다(긴 목록 전체를 다시 배치하지 않고, 맨 아래 스크롤 위치도 그대로)', () => {
    expect(tabLayoutSource).toContain("'with-plan-bar': hasPlanBar")
  })
})
