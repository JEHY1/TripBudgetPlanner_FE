// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, type Component } from 'vue'
import PlaceDetailSheet from './PlaceDetailSheet.vue'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, mountPages, settle, usePinia, json } from '@/test/mountPage'

const closed = vi.fn()
const Host: Component = { render: () => h(PlaceDetailSheet, { attractionId: 'a-1', onClose: closed }) }
let page: Awaited<ReturnType<typeof mountPages>>
let deletes: string[]
let reply: () => Response

async function open(expenses: Array<{ id: string; amount: number }>, expensesError: string | null = null) {
  const trips = useTripStore()
  trips.setOwner('user-a')
  trips.workspaces = [
    {
      trip: { id: 't-1', status: 'ONGOING', startDate: '2020-01-01', endDate: '2020-01-02', version: 4, completedAt: null },
      places: [
        { id: 'p-1', attractionId: 'a-1', name: '첨성대', address: null, imageUrl: null, plannedCost: 30000, visitedOn: '2020-01-01', sortOrder: 0 },
      ],
      removedPlaces: [],
      expenses: expenses.map((item) => ({ ...item, tripPlaceId: 'p-1' })),
      expensesError,
      budget: null,
    },
  ] as unknown as typeof trips.workspaces
  trips.currentId = 't-1'
  page = await mountPages(createTestRouter({ explore: Host }), '/explore')
}
async function press(text: string) {
  button(page.overlay, text).click()
  await settle()
}

beforeEach(() => {
  usePinia()
  closed.mockClear()
  setAccessToken('token')
  deletes = []
  reply = () => new Response(null, { status: 204, headers: { ETag: '"5"' } })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (init.method !== 'DELETE') return json({ code: 'INTERNAL' }, 500)
    deletes.push(url)
    return reply()
  })
})
afterEach(() => {
  page.unmount()
  setAccessToken(null)
  vi.unstubAllGlobals()
})

describe('장소 빼기 확인', () => {
  it('바로 빼지 않고 남는 것과 사라지는 것을 알리며, 취소하면 그대로다', async () => {
    await open([{ id: 'e-1', amount: 11000 }, { id: 'e-2', amount: 7000 }])
    await press('내 여행에서 빼기')
    expect(page.overlay.textContent).toContain('소비 2건(18,000원)은 지워지지 않아요')
    expect(page.overlay.textContent).toContain('예상 비용과 방문일도 함께 빠져요')
    await press('취소')
    expect(deletes).toEqual([])
    expect(useTripStore().current.places).toHaveLength(1)
    expect(page.overlay.textContent).toContain('방문일 저장')
    expect(closed).not.toHaveBeenCalled()
  })

  it('확인하면 한 번만 빼고 닫는다', async () => {
    await open([])
    await press('내 여행에서 빼기')
    expect(page.overlay.textContent).not.toContain('지워지지 않아요')
    const confirm = button(page.overlay, '여행에서 빼기')
    confirm.click()
    confirm.click()
    await settle()
    expect(deletes).toHaveLength(1)
    expect(useTripStore().current.places).toHaveLength(0)
    expect(closed).toHaveBeenCalledTimes(1)
  })

  it('실패하면 확인 시트에 이유를 보여 준다', async () => {
    reply = () => json({ code: 'INTERNAL' }, 500)
    await open([])
    await press('내 여행에서 빼기')
    await press('여행에서 빼기')
    expect(page.overlay.querySelector('[role="alert"]')?.textContent).toContain('장소를 제거하지 못했어요')
    expect(closed).not.toHaveBeenCalled()
  })

  it('소비 목록을 못 받았으면 건수를 단정하지 않는다', async () => {
    await open([], 'NETWORK_ERROR')
    await press('내 여행에서 빼기')
    expect(page.overlay.textContent).toContain('기록한 소비가 있다면 지워지지 않아요')
  })
})
