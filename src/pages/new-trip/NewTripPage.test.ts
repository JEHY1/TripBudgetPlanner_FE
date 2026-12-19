// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NewTripPage from './NewTripPage.vue'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { DRAFT_STORAGE_KEY } from '@/domains/auth/stores/draftStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, type, usePinia } from '@/test/mountPage'

const USER = { id: 'user-a', loginId: 'a', nickname: 'A' }
const SEOUL = { id: '1', code: '1', name: '서울특별시', parentId: null }
const GWANGJU = { id: '5', code: '5', name: '광주광역시', parentId: null }
const JEONNAM = { id: '16', code: '38', name: '전라남도', parentId: null }
const MERGED = { ...JEONNAM, name: '전남광주통합특별시' }
const BEFORE = [SEOUL, GWANGJU, JEONNAM]
const AFTER = [SEOUL, MERGED]
const GONE = '지역 목록이 바뀌었어요. 대표 지역을 다시 골라 주세요.'
const TRIP = {
  id: 't-1',
  name: '무등산',
  regionId: GWANGJU.id as string | null,
  status: 'PLANNING',
  startDate: '2030-01-01',
  endDate: '2030-01-02',
  budget: null,
  initialBudget: null,
  completedAt: null,
  version: 1,
}

let page: Awaited<ReturnType<typeof mountPages>> | undefined
/** 서버의 지역 목록. null이면 실패한다. */
let serverRegions: typeof BEFORE | null
let writes: Array<{ method: string; body: Record<string, unknown> }>

beforeEach(() => {
  usePinia()
  sessionStorage.clear()
  serverRegions = AFTER
  writes = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (address: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      if (address.endsWith('/regions')) return serverRegions ? json(serverRegions) : json({ code: 'INTERNAL' }, 500)
      if (method === 'POST' || method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        writes.push({ method, body })
        // BE처럼 보낸 지역이 없으면 거절하고, 안 보낸 지역은 저장된 값을 그대로 둔다.
        if (body.regionId != null && !serverRegions?.some((region) => region.id === body.regionId)) {
          return json({ code: 'INVALID_REGION' }, 400)
        }
        return json({ ...TRIP, regionId: MERGED.id, ...body, version: 2 })
      }
      if (address.includes('/trips?')) return json({ items: [{ ...TRIP, regionId: MERGED.id }], totalPages: 1 })
      return json({ code: 'RESOURCE_NOT_FOUND' }, 404)
    }),
  )
  useAuthStore().user = USER
  setAccessToken('token')
  useTripStore().setOwner(USER.id)
})

afterEach(() => {
  page?.unmount()
  page = undefined
  setAccessToken(null)
  vi.unstubAllGlobals()
})

async function open(path: string) {
  page = await mountPages(createTestRouter({ 'new-trip': NewTripPage, 'edit-trip': NewTripPage }), path)
}
const root = () => page!.root
async function press(text: string) {
  button(root(), text).click()
  await settle()
}
const selected = () => root().querySelector('.region-chip.selected')?.textContent?.trim() ?? null
const error = () => root().querySelector('.error')?.textContent ?? null
const stepLabel = () => root().querySelector('.step-label')?.textContent

function saveDraft(path: string, data: Record<string, unknown> = {}) {
  sessionStorage.setItem(
    DRAFT_STORAGE_KEY,
    JSON.stringify({
      userId: USER.id,
      path,
      data: {
        name: '작성하던 여행',
        regionId: GWANGJU.id,
        startDate: '2030-02-01',
        endDate: '2030-02-03',
        budget: 50000,
        budgetSet: true,
        lastCreateBody: '',
        idempotencyKey: '',
        ...data,
      },
    }),
  )
}

describe('새 여행에 없어진 지역이 남아 있을 때', () => {
  it('이유를 알리고 다시 고르게 하며, 고르면 나머지 내용 그대로 저장한다', async () => {
    saveDraft('/trips/new')
    await open('/trips/new')
    expect(selected()).toBeNull()

    await press('다음')
    expect(error()).toBe(GONE)
    expect(stepLabel()).toBe('1/3')

    await press('전남광주통합특별시')
    await press('다음')
    await press('다음')
    await press('여행 만들기')
    expect(writes.map(({ body }) => body)).toEqual([
      { name: '작성하던 여행', regionId: MERGED.id, startDate: '2030-02-01', endDate: '2030-02-03', budget: 50000 },
    ])
  })

  it('마지막 단계에서 복원해도 지역 없이 저장하지 않는다', async () => {
    saveDraft('/trips/new?step=3')
    await open('/trips/new?step=3')
    await press('여행 만들기')
    expect(error()).toBe(GONE)
    expect(writes).toEqual([])
  })

  it('지역 목록을 받지 못했으면 이 이유로 막지 않는다', async () => {
    serverRegions = null
    saveDraft('/trips/new')
    await open('/trips/new')
    expect(root().textContent).toContain('지역 선택을 사용할 수 없어요.')
    await press('다음')
    expect(stepLabel()).toBe('2/3')
  })

  it('새로고침하지 않은 화면은 서버가 거절하면 목록만 다시 받고 자동으로 다시 저장하지 않는다', async () => {
    useTripStore().regions = BEFORE
    await open('/trips/new')
    type(root().querySelector('.name-field input')!, '새 여행')
    await press('광주광역시')
    await press('다음')
    await press('다음')
    await press('여행 만들기')

    expect(writes).toHaveLength(1)
    expect(error()).toBe(GONE)
    expect(useTripStore().regions).toEqual(AFTER)

    await press('여행 만들기')
    expect(writes).toHaveLength(1)
  })

  it('거절 뒤 목록을 다시 받지 못하면 예전 목록으로 판정하지 않고 서버에 맡긴다', async () => {
    useTripStore().regions = [SEOUL]
    serverRegions = null
    saveDraft('/trips/new?step=3')
    await open('/trips/new?step=3')
    useTripStore().regionsError = 'INTERNAL'
    await press('여행 만들기')
    expect(writes).toHaveLength(1)
    expect(error()).toBe(GONE)
  })
})

describe('저장된 여행 수정', () => {
  function openTrip(regionId: string | null, regions: typeof BEFORE) {
    const trips = useTripStore()
    trips.regions = regions
    trips.workspaces = [
      { trip: { ...TRIP, regionId }, places: [], removedPlaces: [], expenses: [], budget: null },
    ] as unknown as typeof trips.workspaces
    trips.currentId = TRIP.id
    trips.initialized = true
  }

  it('예전 지역이 남은 화면에서도 이름만 바꾸면 지역을 보내지 않고 저장한다', async () => {
    openTrip(GWANGJU.id, BEFORE)
    await open('/trips/t-1/edit')
    type(root().querySelector('.name-field input')!, '새 이름')
    await press('다음')
    await press('수정 저장')
    expect(writes).toEqual([
      { method: 'PATCH', body: { name: '새 이름', startDate: TRIP.startDate, endDate: TRIP.endDate } },
    ])
    expect(useTripStore().trip.regionId).toBe(MERGED.id)
  })

  it('지역을 바꾸거나 지우면 그 값을 보낸다', async () => {
    openTrip(MERGED.id, AFTER)
    await open('/trips/t-1/edit')
    await press('전남광주통합특별시')
    await press('다음')
    await press('수정 저장')
    expect(writes[0].body.regionId).toBeNull()
  })

  it('지역을 바꾸지 않은 작성 내용은 지금 저장된 지역으로 이어 쓴다', async () => {
    openTrip(MERGED.id, AFTER)
    saveDraft('/trips/t-1/edit', { originalRegionId: GWANGJU.id })
    await open('/trips/t-1/edit')
    expect(selected()).toBe('전남광주통합특별시')
    await press('다음')
    await press('수정 저장')
    expect(writes[0].body).not.toHaveProperty('regionId')
    expect(writes[0].body.name).toBe('작성하던 여행')
  })

  it('없어진 지역으로 바꿔 서버가 거절하면 작성 내용을 두고 목록과 저장된 지역을 맞춘다', async () => {
    openTrip(SEOUL.id, BEFORE)
    await open('/trips/t-1/edit')
    type(root().querySelector('.name-field input')!, '새 이름')
    await press('광주광역시')
    await press('다음')
    await press('수정 저장')
    expect(writes).toHaveLength(1)
    expect(error()).toBe(GONE)
    expect(useTripStore().trip.region).toBe('전남광주통합특별시')

    page!.root.querySelector<HTMLButtonElement>('header button, [aria-label="뒤로"]')!.click()
    await settle()
    expect(root().querySelector<HTMLInputElement>('.name-field input')!.value).toBe('새 이름')
    await press('전남광주통합특별시')
    await press('다음')
    await press('수정 저장')
    expect(writes[1].body).toMatchObject({ name: '새 이름', regionId: MERGED.id })
  })
})
