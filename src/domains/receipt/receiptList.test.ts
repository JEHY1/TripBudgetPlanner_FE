import { afterEach, describe, expect, it, vi } from 'vitest'
import { listAllReceipts, listReceipts, UNSETTLED_RECEIPT_STATUSES, type ReceiptDto, type ReceiptPageDto } from './api'
import { clearLegacyPendingReceipts } from './legacyPendingReceipts'

function receipt(id: string): ReceiptDto {
  return {
    id,
    tripId: '1',
    expenseId: null,
    status: 'REVIEW_REQUIRED',
    uploadedAt: '2026-12-01T00:00:00Z',
    processedAt: null,
    confirmedAt: null,
    imageExpiresAt: null,
    imageDeletedAt: null,
    merchantName: null,
    transactionDate: null,
    currency: 'KRW',
    totalAmount: 1000,
    ocrErrorCode: null,
    possibleDuplicate: false,
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('listReceipts', () => {
  it('GET /trips/{tripId}/receipts에 status 반복 파라미터와 cursor·limit을 보낸다', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ items: [], nextCursor: null }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await listReceipts('7', { status: ['REVIEW_REQUIRED', 'FAILED'], cursor: 'abc', limit: 500 })
    const url = new URL(String((fetchMock.mock.calls[0] as unknown[])[0]), 'http://localhost')
    expect(url.pathname).toMatch(/\/trips\/7\/receipts$/)
    expect(url.searchParams.getAll('status')).toEqual(['REVIEW_REQUIRED', 'FAILED'])
    expect(url.searchParams.get('cursor')).toBe('abc')
    expect(url.searchParams.get('limit')).toBe('100')
  })
})

describe('listAllReceipts', () => {
  it('nextCursor가 null이 될 때까지 이어 받는다', async () => {
    const pages: Record<string, ReceiptPageDto> = {
      start: { items: [receipt('3'), receipt('2')], nextCursor: 'c1' },
      c1: { items: [receipt('1')], nextCursor: null },
    }
    const fetchPage = vi.fn(async (_tripId: string, query: { cursor?: string | null } = {}) => pages[query.cursor ?? 'start'])
    const items = await listAllReceipts('1', { status: UNSETTLED_RECEIPT_STATUSES }, fetchPage)
    expect(items.map((item) => item.id)).toEqual(['3', '2', '1'])
    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(fetchPage.mock.calls[1][1]).toMatchObject({ cursor: 'c1', status: UNSETTLED_RECEIPT_STATUSES, limit: 100 })
  })

  it('같은 커서가 반복되면 멈춘다', async () => {
    const fetchPage = vi.fn(async () => ({ items: [receipt('1')], nextCursor: 'same' }))
    await expect(listAllReceipts('1', {}, fetchPage)).rejects.toThrow('INVALID_API_RESPONSE')
    expect(fetchPage).toHaveBeenCalledTimes(2)
  })
})

describe('clearLegacyPendingReceipts', () => {
  it('예전 로컬 영수증 ID 키만 지운다', () => {
    const data = new Map<string, string>([
      ['enjoytrip:pending-receipts:v1:user-1', '{"1":["9"]}'],
      ['enjoytrip:pending-receipts:v1:user-2', '{}'],
      ['enjoytrip:trip-data:v2:user-1', '{}'],
    ])
    const storage = {
      get length() {
        return data.size
      },
      key: (index: number) => [...data.keys()][index] ?? null,
      removeItem: (key: string) => void data.delete(key),
    }
    expect(clearLegacyPendingReceipts(storage)).toBe(2)
    expect([...data.keys()]).toEqual(['enjoytrip:trip-data:v2:user-1'])
  })

  it('저장소가 없으면 아무것도 하지 않는다', () => {
    expect(clearLegacyPendingReceipts(null)).toBe(0)
  })
})
