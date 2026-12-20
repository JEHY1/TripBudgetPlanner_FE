import { effectScope, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { json } from '@/test/mountPage'
import { useFinalReport } from './composables/useFinalReport'

const snapshot = (spentTotal: number) => ({
  asOf: '2026-12-20',
  currency: 'KRW',
  initialBudget: 100000,
  currentBudget: 100000,
  spentTotal,
  remaining: 100000 - spentTotal,
  spentRate: spentTotal / 100000,
  initialBudgetDiff: spentTotal - 100000,
  today: { date: '2026-12-20', amount: 0, count: 0, byCategory: [] },
  byCategory: [],
  byPlace: [],
  byDay: [],
  remainingDays: 1,
  dailyRecommendedAmount: 0,
})
const page = (spentTotal: number) =>
  json({
    items: [{ id: '5', kind: 'final', reportDate: '2026-12-20', sourceVersion: 1, numericSnapshot: snapshot(spentTotal), generatedAt: '2026-12-20T00:00:00Z' }],
    page: 0,
    size: 1,
    totalElements: 1,
    totalPages: 1,
  })
const flush = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }
}

let replies: Array<(response: Response) => void>
let scope: ReturnType<typeof effectScope>
let final: ReturnType<typeof useFinalReport>

/** 여행 상태만 바꾼다. 서버 응답은 `replies`로 순서를 정한다. */
function setTrip(status: 'ONGOING' | 'COMPLETED', completedAt: string | null) {
  const trips = useTripStore()
  trips.workspaces[0] = { ...trips.workspaces[0], trip: { ...trips.workspaces[0].trip, status, completedAt } }
}

beforeEach(async () => {
  setActivePinia(createPinia())
  replies = []
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => replies.push(resolve))))
  const trips = useTripStore()
  trips.workspaces = [
    { trip: { id: '1', name: '경주', status: 'COMPLETED', completedAt: '2026-12-20T01:00:00Z', version: 1 }, places: [], expenses: [] },
  ] as unknown as typeof trips.workspaces
  trips.currentId = '1'
  scope = effectScope()
  final = scope.run(() => useFinalReport())!
  await flush()
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

describe('재개 후 다시 결산한 최종 리포트', () => {
  it('재개하면 이전 리포트를 지우고, 다시 결산하면 새로 받는다', async () => {
    replies[0](page(30000))
    await flush()
    expect(final.report.value?.numericSnapshot.spentTotal).toBe(30000)

    setTrip('ONGOING', null)
    await flush()
    expect(final.report.value).toBeNull()

    setTrip('COMPLETED', '2026-12-20T02:00:00Z')
    await flush()
    expect(final.report.value).toBeNull()
    replies[1](page(120000))
    await flush()
    expect(final.report.value?.numericSnapshot.spentTotal).toBe(120000)
  })

  it('첫 결산 때 보낸 조회가 늦게 끝나도 새 리포트를 덮어쓰지 않는다', async () => {
    setTrip('ONGOING', null)
    await flush()
    setTrip('COMPLETED', '2026-12-20T02:00:00Z')
    await flush()
    replies[1](page(120000))
    await flush()
    replies[0](page(30000))
    await flush()
    expect(final.report.value?.numericSnapshot.spentTotal).toBe(120000)
    expect(final.loading.value).toBe(false)
  })

  it('다른 기기에서 다시 결산해 완료 시각만 바뀌어도 새로 받는다', async () => {
    replies[0](page(30000))
    await flush()
    setTrip('COMPLETED', '2026-12-20T03:00:00Z')
    await flush()
    expect(final.report.value).toBeNull()
    replies[1](page(120000))
    await flush()
    expect(final.report.value?.numericSnapshot.spentTotal).toBe(120000)
  })
})
