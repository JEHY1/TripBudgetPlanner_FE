import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/shared/api/client'
import { json } from '@/test/mountPage'
import { performance, performanceDetail, performancePage } from '@/test/performanceApi'
import { getPerformance, searchPerformances } from './api'
import { costText, isResultUnknown } from '@/domains/place/placeCost'
import { collectionText, groupPriceText, priceText } from './labels'
import { initialPeriod, periodError } from './period'

const TODAY = '2026-12-22'
const { signal } = new AbortController()
afterEach(() => vi.unstubAllGlobals())

describe('금액', () => {
  it.each([
    ['PAID', 30_000, '30,000원부터', '2명 60,000원부터'],
    ['FREE', 0, '무료', ''],
    ['UNKNOWN', null, '요금 확인 필요', ''],
    ['UNCHECKED', null, '요금 확인 필요', ''],
  ])('%s를 구분해 적는다', (priceState, sortAmount, one, two) => {
    expect(priceText({ priceState, sortAmount })).toBe(one)
    expect(groupPriceText({ priceState, sortAmount }, 2)).toBe(two)
  })

  it('금액이 비었거나 모르는 상태면 0원이나 무료로 적지 않는다', () => {
    expect(priceText({ priceState: 'PAID', sortAmount: null })).toBe('요금 확인 필요')
    expect(priceText({ priceState: 'NEW_STATE', sortAmount: 0 })).toBe('요금 확인 필요')
  })

  it('예상 비용의 미정과 무료를 구분한다', () => {
    expect([null, 0, 5_000].map(costText)).toEqual(['미정', '0원(무료)', '5,000원'])
  })
})

describe('기간', () => {
  it.each([
    ['앞으로 갈 여행은 그대로', '2026-12-24', '2026-12-26', '2026-12-24', '2026-12-26'],
    ['여행 중이면 지난 날을 뺀다', '2026-12-20', '2026-12-26', '2026-12-22', '2026-12-26'],
    ['14일이 넘으면 앞의 14일', '2026-12-24', '2027-01-20', '2026-12-24', '2027-01-06'],
    ['끝난 여행은 오늘부터 같은 일수', '2026-12-01', '2026-12-03', '2026-12-22', '2026-12-24'],
    ['길었던 끝난 여행도 14일까지', '2026-11-01', '2026-11-30', '2026-12-22', '2027-01-04'],
  ])('%s', (_name, startDate, endDate, from, to) => {
    expect(initialPeriod({ startDate, endDate }, TODAY)).toEqual({ from, to })
  })

  it('첫날과 마지막 날을 합쳐 14일까지만 받는다', () => {
    expect(periodError({ from: '2026-12-24', to: '2027-01-06' }, TODAY)).toBe('')
    expect(periodError({ from: '2026-12-24', to: '2027-01-07' }, TODAY)).toContain('14일까지')
  })

  it('지난 날, 뒤집힌 날, 빈 날, 너무 먼 날은 이유를 알린다', () => {
    expect(periodError({ from: '2026-12-21', to: '2026-12-22' }, TODAY)).toContain('지난 날짜')
    expect(periodError({ from: '2026-12-24', to: '2026-12-23' }, TODAY)).toContain('첫날 이후')
    expect(periodError({ from: '', to: '2026-12-23' }, TODAY)).toContain('골라 주세요')
    expect(periodError({ from: '2027-12-20', to: '2027-12-23' }, TODAY)).toContain('365일')
  })

  it('다 모으지 못한 날짜만 알린다', () => {
    expect(collectionText('2026-12-31', '2026-12-31')).toBe('')
    expect(collectionText('2026-12-31', '2027-01-01')).toContain('아직 다 모으지 못한 날짜')
    expect(collectionText(null, '2026-12-31')).toContain('모으고 있어요')
  })
})

describe('응답 확인', () => {
  const reply = (body) => vi.stubGlobal('fetch', vi.fn(async () => json(body)))

  it.each([
    ['https://ticket.example.com/1', 'https://ticket.example.com/1'],
    ['http://ticket.example.com/1', 'http://ticket.example.com/1'],
    ['javascript:alert(1)', null],
    ['data:text/html,x', null],
    ['ticket.example.com', null],
    [null, null],
  ])('%s 링크는 %s', async (linkUrl, expected) => {
    reply(performanceDetail('7', {}, { linkUrl }))
    expect((await getPerformance('7', signal)).linkUrl).toBe(expected)
  })

  it('모양이 다른 응답은 오류로 본다', async () => {
    const query = { from: TODAY, to: TODAY, regionId: '', keyword: '', page: 0 }
    reply({})
    await expect(searchPerformances(query, signal)).rejects.toThrow('INVALID_API_RESPONSE')
    reply(performancePage([performance('7', { sortAmount: '20000' })]))
    await expect(searchPerformances(query, signal)).rejects.toThrow('INVALID_API_RESPONSE')
  })
})

describe('담기 결과를 모르는 오류', () => {
  it.each([
    [new ApiError(0, 'NETWORK_ERROR'), true],
    [new ApiError(0, 'TIMEOUT'), true],
    [new ApiError(500, 'INTERNAL_ERROR'), true],
    [new ApiError(503, 'HTTP_503'), true],
    [new ApiError(409, 'IDEMPOTENCY_IN_PROGRESS'), true],
    [new ApiError(503, 'PRICE_SOURCE_UNAVAILABLE'), false],
    [new ApiError(409, 'PERFORMANCE_NOT_AVAILABLE'), false],
    [new ApiError(409, 'TRIP_COMPLETED'), false],
    [new ApiError(404, 'RESOURCE_NOT_FOUND'), false],
  ])('%s → %s', (error, unknown) => expect(isResultUnknown(error)).toBe(unknown))
})
