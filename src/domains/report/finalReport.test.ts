import { afterEach, describe, expect, it, vi } from 'vitest'
import { getFinalReport } from './api'

afterEach(() => vi.unstubAllGlobals())

describe('getFinalReport', () => {
  it('GET /trips/{tripId}/reports?kind=final 첫 항목을 돌려준다', async () => {
    const report = { id: '5', kind: 'final', reportDate: '2026-12-10', sourceVersion: 4, numericSnapshot: {}, generatedAt: '2026-12-10T03:00:00Z' }
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ items: [report], page: 0, size: 1, totalElements: 1, totalPages: 1 }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)
    await expect(getFinalReport('3')).resolves.toEqual(report)
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]), 'http://localhost')
    expect(url.pathname).toMatch(/\/trips\/3\/reports$/)
    expect(url.searchParams.get('kind')).toBe('final')
  })

  it('최종 리포트가 없으면 null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ items: [], page: 0, size: 1, totalElements: 0, totalPages: 0 }), { status: 200 })),
    )
    await expect(getFinalReport('3')).resolves.toBeNull()
  })
})
