import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ref } from 'vue'
import { visitReferenceDate, visitStateOf } from './visit'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { setAccessToken } from '@/shared/api/client'
import { useReportCharts } from '@/pages/report/composables/useReportCharts'

const ongoing = { status: 'ONGOING', completedAt: null }
const originalTimeZone = process.env.TZ

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  process.env.TZ = originalTimeZone
})

function stateAt(now: string, visitedOn: string | null, trip: Parameters<typeof visitReferenceDate>[0] = ongoing) {
  vi.setSystemTime(new Date(now))
  return visitStateOf(visitedOn, visitReferenceDate(trip))
}

describe('방문 상태 (Asia/Seoul 기준)', () => {
  it('어제와 오늘은 방문, 내일은 방문 예정이다', () => {
    const noon = '2026-12-18T12:00:00+09:00'
    expect(stateAt(noon, '2026-12-17')).toBe('visited')
    expect(stateAt(noon, '2026-12-18')).toBe('visited')
    expect(stateAt(noon, '2026-12-19')).toBe('planned')
    expect(stateAt(noon, null)).toBe('none')
  })

  it('서울 자정에 바뀐다', () => {
    expect(stateAt('2026-12-18T23:59:59+09:00', '2026-12-19')).toBe('planned')
    expect(stateAt('2026-12-19T00:00:00+09:00', '2026-12-19')).toBe('visited')
  })

  it.each(['Pacific/Kiritimati', 'America/Los_Angeles', 'UTC'])('기기 시간대가 %s여도 서울 날짜로 본다', (timeZone) => {
    process.env.TZ = timeZone
    expect(stateAt('2026-12-18T23:59:00+09:00', '2026-12-19')).toBe('planned')
    expect(stateAt('2026-12-19T00:01:00+09:00', '2026-12-19')).toBe('visited')
  })

  it('완료한 여행은 오늘이 아니라 완료한 날(서울)과 비교한다', () => {
    // 서울 12월 18일 00:30에 완료
    const completed = { status: 'COMPLETED', completedAt: '2026-12-17T15:30:00Z' }
    expect(stateAt('2027-01-10T12:00:00+09:00', '2026-12-18', completed)).toBe('visited')
    expect(stateAt('2027-01-10T12:00:00+09:00', '2026-12-19', completed)).toBe('planned')
  })
})

describe('방문 상태를 쓰는 곳', () => {
  function openTrip(trip: Record<string, unknown>) {
    setActivePinia(createPinia())
    const trips = useTripStore()
    trips.setOwner('user-a')
    trips.workspaces = [
      {
        trip: { id: 't-1', version: 1, startDate: '2026-12-17', endDate: '2026-12-20', ...trip },
        places: ['2026-12-17', '2026-12-18', '2026-12-19', null].map((visitedOn, index) => ({
          id: `p-${index}`,
          attractionId: `a-${index}`,
          name: visitedOn ?? '미정',
          plannedCost: null,
          visitedOn,
          sortOrder: index,
        })),
        removedPlaces: [],
        expenses: [],
        budget: null,
      },
    ] as unknown as typeof trips.workspaces
    trips.currentId = 't-1'
    return trips
  }

  it('리포트의 발걸음이 닿은 곳에서 방문 예정을 뺀다', () => {
    vi.setSystemTime(new Date('2026-12-18T12:00:00+09:00'))
    openTrip(ongoing)
    expect(useReportCharts(ref(null)).visited.value.map((place) => place.name)).toEqual(['2026-12-17', '2026-12-18'])
  })

  it('방문 예정을 누르면 지우지 않고 오늘 방문한 것으로 바꾸고, 방문한 곳은 해제한다', async () => {
    vi.setSystemTime(new Date('2026-12-18T12:00:00+09:00'))
    const trips = openTrip(ongoing)
    setAccessToken('token')
    const bodies: unknown[] = []
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)))
      return new Response(JSON.stringify({ code: 'INTERNAL' }), { status: 500 })
    })
    await trips.toggleVisited('p-2', '2026-12-18').catch(() => undefined)
    await trips.toggleVisited('p-1', '2026-12-18').catch(() => undefined)
    vi.unstubAllGlobals()
    setAccessToken(null)
    expect(bodies).toEqual([{ visitedOn: '2026-12-18' }, { visitedOn: null }])
  })
})
