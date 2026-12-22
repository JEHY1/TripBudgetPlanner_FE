// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { problem } from '@/test/chatApi'
import { click, leg, open, overlay, root, server, setUpCostsPage, text } from '@/test/costsPage'
import { button, json, settle, type } from '@/test/mountPage'
import { PERFORMANCE_CREDIT, amountInput, openTab, sentTo } from '@/test/performanceApi'
import {
  attractionPlace,
  feeInfo,
  feeItem,
  feeNames,
  feeRows,
  openFees,
  placeFees,
  rowText,
  savePlaces,
  serveReplies,
  servePlaceFees,
  waitingItem,
} from '@/test/placeFeeApi'
import { priceSources } from '@/test/transportApi'

const TOUR_CREDIT = '관광정보 출처: 한국관광공사(TourAPI)'

setUpCostsPage()
beforeEach(servePlaceFees)

const results = () => root().querySelector('.results')
const status = () => results().querySelector('[role="status"]').textContent
const tabNames = () => [...root().querySelectorAll('[role="tab"]')].map((item) => item.textContent.trim())

describe('보여 줄지', () => {
  const sources = (performance, placeFee) => () =>
    json({ ...priceSources(), performance: { status: performance }, placeFee: { status: placeFee } })

  it.each([
    ['AVAILABLE', 'AVAILABLE', ['교통', '공연', '입장료'], '비용 찾기'],
    ['AVAILABLE', 'UNAVAILABLE', ['교통', '공연'], '비용 찾기'],
    ['UNAVAILABLE', 'AVAILABLE', ['교통', '입장료'], '비용 찾기'],
    ['UNAVAILABLE', 'UNAVAILABLE', [], '교통비 비교'],
  ])('공연 %s, 입장료 %s', async (performance, placeFee, names, title) => {
    server.routes['GET /price-sources'] = sources(performance, placeFee)
    await open()
    expect(tabNames()).toEqual(names)
    expect(root().querySelector('h1').textContent).toBe(title)
    expect(leg('가는 편')).toBeTruthy()
    expect(server.feeCalls).toEqual([])
  })

  it('placeFee가 없는 이전 서버면 입장료 탭이 없다', async () => {
    server.routes['GET /price-sources'] = () => json({ ...priceSources(), performance: { status: 'AVAILABLE' } })
    await open()
    expect(tabNames()).toEqual(['교통', '공연'])
    expect(server.feeCalls).toEqual([])
  })

  it('탭을 열 때 여행 기간으로 한 번만 부르고, 탭을 오가도 다시 부르지 않는다', async () => {
    await open()
    expect(server.feeCalls).toEqual([])
    await openTab('입장료')
    await openTab('교통')
    await openTab('입장료')
    expect(server.feeCalls).toEqual([{ from: '2026-12-24', to: '2026-12-26' }])
  })
})

describe('목록', () => {
  it('서버 순서로 보여 주고 무료와 모름, 원문과 확인한 때를 구분한다', async () => {
    serveReplies([
      placeFees([
        feeItem(3, 0),
        feeItem(1, 5_000, { fee: feeInfo(5_000, { text: '어른 5,000원\n<img src=x onerror=alert(1)>', freshness: 'SAVED' }) }),
        feeItem(2, null),
      ]),
    ])
    await openFees()
    expect(feeNames()).toEqual(['장소 3', '장소 1', '장소 2'])
    expect(feeRows().map((row) => row.querySelector('.price b').textContent)).toEqual(['무료', '5,000원부터', '요금 확인 필요'])
    expect(feeRows()[1].querySelector('.fee-text').textContent).toBe('어른 5,000원\n<img src=x onerror=alert(1)>')
    expect(root().querySelector('img')).toBeNull()
    expect(rowText(1)).toContain('12.20(일) 14:03에 확인한 값이에요. 지금은 다를 수 있어요.')
    expect(rowText(2)).toContain('금액을 하나로 정하지 못했어요.')
    expect(rowText(2)).not.toMatch(/0원|무료/)
    expect(text()).toContain('금액을 확인하지 못한 곳이 1곳 있어')
    expect(text()).toContain('쉬는 날은 확인하지 않으니')
    expect(text()).not.toMatch(/최저가|가장/)
    expect(status()).toBe('3곳 중 2곳의 금액을 확인했어요.')
  })

  it('안내가 비어 있으면 무료로 보이지 않는다', async () => {
    serveReplies([placeFees([feeItem(1, null, { fee: feeInfo(null, { text: null }) })])])
    await openFees()
    expect(rowText(0)).toContain('요금 확인 필요')
    expect(rowText(0)).toContain('등록된 요금 안내가 없어요.')
    expect(rowText(0)).not.toContain('무료')
    expect(rowText(0)).not.toContain('확인한 값')
    expect(text()).toContain('금액을 확인한 곳이 아직 없어요.')
  })

  it.each([
    ['LIMITED', '오늘은 더 확인할 수 없어요.'],
    ['FAILED', '불러오지 못했어요.'],
    ['SKIPPED', '지금은 요금 안내를 새로 받지 않는 곳이에요.'],
    ['NOT_SUPPORTED', '요금 안내가 제공되지 않는 곳이에요.'],
  ])('%s면 까닭을 알리고 직접 넣게 한다. 저장된 안내가 있으면 함께 보여 준다', async (feeState, message) => {
    serveReplies([
      placeFees([feeItem(2, 3_000, { feeState, fee: feeInfo(3_000, { freshness: 'SAVED' }) }), waitingItem(1, feeState)]),
    ])
    savePlaces([attractionPlace(1), attractionPlace(2)])
    await openFees()
    expect(rowText(0)).toContain('3,000원부터')
    expect(rowText(0)).toContain('확인한 값이에요.')
    expect(rowText(0)).toContain(message)
    expect(rowText(1)).toContain(`${message} 금액을 직접 넣어 주세요.`)
    expect(button(feeRows()[1], '직접 입력')).toBeTruthy()
    expect(server.feeCalls).toHaveLength(1)
  })

  it.each([
    ['AVAILABLE', ''],
    ['OUTSIDE_PERIOD', '고른 기간에는 열리지 않아요.'],
    ['DATES_UNKNOWN', '축제 날짜를 확인해 주세요.'],
    ['UNCONFIRMED', '지금은 확인되지 않아요.'],
  ])('%s', async (availability, message) => {
    serveReplies([placeFees([feeItem(1, 1_000, { availability, startDate: '2026-12-01', endDate: '2026-12-05' })])])
    await openFees()
    expect(feeRows()[0].querySelector('.availability')?.textContent ?? '').toBe(message)
    expect(rowText(0)).toContain('12.1(화) – 12.5(토)')
    expect(text()).not.toContain('취소')
    expect(button(feeRows()[0], '확인하고 정하기')).toBeTruthy()
  })

  it.each([
    [[feeItem(1)], true, false],
    [[feeItem(1, 1_000, { attractionId: null, performanceId: '7' })], false, true],
    [[feeItem(1), feeItem(2, 2_000, { attractionId: null, performanceId: '7' })], true, true],
  ])('보여 주는 장소에 맞는 출처를 표시한다 %#', async (items, tour, performance) => {
    serveReplies([placeFees(items)])
    await openFees()
    expect(text().includes(TOUR_CREDIT)).toBe(tour)
    expect(text().includes(PERFORMANCE_CREDIT)).toBe(performance)
  })

  it('인원을 늘리면 합계를 함께 보여 준다', async () => {
    await openFees()
    root().querySelector('.panel:last-child [aria-label="인원 늘리기"]').click()
    await settle()
    expect(rowText(0)).toContain('1,000원부터2명 2,000원부터')
  })

  it('담은 장소가 없으면 탐색으로 가는 길을 준다', async () => {
    savePlaces([])
    serveReplies([placeFees([])])
    await openFees()
    expect(text()).toContain('아직 담은 장소가 없어요.')
    await click(results(), '장소 탐색하기')
    expect(server.router.currentRoute.value.path).toBe('/explore')
  })
})

describe('조회 실패', () => {
  it('요청 제한이면 Retry-After 뒤에 다시 부른다', async () => {
    serveReplies([() => json({ code: 'RATE_LIMITED' }, 429, { 'Retry-After': '1' }), placeFees([feeItem(1)])])
    await openFees()
    expect(server.feeCalls).toHaveLength(1)
    await new Promise((resolve) => setTimeout(resolve, 1_050))
    await settle()
    expect(server.feeCalls).toHaveLength(2)
    expect(feeNames()).toEqual(['장소 1'])
  })

  it.each([
    [503, 'PRICE_SOURCE_UNAVAILABLE', '지금은 요금 안내를 볼 수 없어요.'],
    [500, 'INTERNAL_ERROR', '요금 안내를 불러오지 못했어요.'],
  ])('%i이면 안내하고, 담은 장소의 비용은 직접 넣을 수 있다', async (code, name, message) => {
    serveReplies([() => problem(code, name)])
    await openFees()
    expect(text()).toContain(message)
    expect(text()).not.toMatch(/무료|0원/)
    await click(feeRows()[0], '직접 입력')
    type(amountInput(), '7000')
    await settle()
    await click(overlay(), '예상 비용으로 저장')
    expect(sentTo('PUT /trips/t-1/places/tp-1/budget')[0].body).toEqual({ plannedCost: 7_000 })
    expect(rowText(0)).toContain('예상 비용 7,000원')
  })

  it('형식이 다른 답은 목록으로 쓰지 않는다', async () => {
    serveReplies([{ items: [{}], retryAfterSeconds: null }])
    await openFees()
    expect(text()).toContain('요금 안내를 불러오지 못했어요.')
  })
})
