// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { deferred, problem } from '@/test/chatApi'
import {
  chooseRoute,
  click,
  enterAmount,
  fareNames,
  leave,
  leg,
  oneWay,
  open,
  overlay,
  pickFare,
  pickTrain,
  root,
  server,
  sheetText,
  text,
  waitSearch,
  setUpCostsPage,
} from '@/test/costsPage'
import { button, json, settle, type } from '@/test/mountPage'
import { fareOption, priceSources, transportFares, transportNode } from '@/test/transportApi'

setUpCostsPage()

describe('조건', () => {
  it('여행 날짜로 시작하고, 지난 여행이면 오늘부터 같은 일수로 바꾼다', async () => {
    await open()
    expect([...root().querySelectorAll('input[type="date"]')].map((input) => input.value)).toEqual(['2026-12-24', '2026-12-26'])
    leave()
    Object.assign(useTripStore().workspaces[0].trip, { startDate: '2026-12-01', endDate: '2026-12-03', status: 'ONGOING' })
    await open()
    expect([...root().querySelectorAll('input[type="date"]')].map((input) => input.value)).toEqual(['2026-12-22', '2026-12-24'])
    expect(text()).toContain('여행 기간이 지나 오늘부터 비교해요.')
  })

  it('수단과 방향마다 따로 조회하고 오는 편은 출발지와 도착지를 바꾼다', async () => {
    await open()
    await chooseRoute('고속버스')
    await chooseRoute('기차')
    await click(root(), '기준 운임 조회')
    expect(server.fareCalls).toEqual([
      { originId: 'EXPRESS_BUS-서울', destinationId: 'EXPRESS_BUS-부산', date: '2026-12-24' },
      { originId: 'TRAIN-서울', destinationId: 'TRAIN-부산', date: '2026-12-24' },
      { originId: 'EXPRESS_BUS-부산', destinationId: 'EXPRESS_BUS-서울', date: '2026-12-26' },
      { originId: 'TRAIN-부산', destinationId: 'TRAIN-서울', date: '2026-12-26' },
    ])
    expect(fareNames('가는 편')).toEqual(['고속버스 우등', '기차 KTX'])
    expect(text()).toContain('공식 기준 운임이 적은 순')
    expect(text()).toContain('국토교통부(TAGO)')
    expect(text()).not.toContain('최저가')
  })

  it('왕복 금액에 인원을 곱해 합치고, 편도로 바꾸면 오는 편을 뺀다', async () => {
    await open()
    await chooseRoute('기차')
    await click(root(), '기준 운임 조회')
    await pickFare('가는 편')
    await pickFare('오는 편')
    root().querySelector('[aria-label="인원 늘리기"]').click()
    await settle()
    expect(text()).toContain('가는 편 + 오는 편 · 2명217,600원')
    await oneWay()
    expect(text()).toContain('가는 편 · 2명108,800원')
  })
})

describe('지점 검색', () => {
  it('입력을 멈춘 뒤 한 번만 부르고 늦게 온 이전 응답은 버린다', async () => {
    const slow = deferred()
    const keywords = []
    server.routes['GET /transport-nodes'] = (query) => {
      keywords.push(query.get('keyword'))
      return query.get('keyword') === '서울' ? slow.promise : json([transportNode('TRAIN', '부산')])
    }
    await open()
    await click(root().querySelector('[aria-label="기차"]'), '출발')
    const input = overlay().querySelector('input[type="search"]')
    type(input, '서')
    type(input, '서울')
    await waitSearch()
    type(input, '부산')
    await waitSearch()
    slow.resolve(json([transportNode('TRAIN', '서울')]))
    await settle()
    expect(keywords).toEqual(['서울', '부산'])
    expect([...overlay().querySelectorAll('.nodes b')].map((item) => item.textContent)).toEqual(['부산'])
  })

  it('시외버스에서 못 찾으면 목록의 빈틈을 알리고 직접 입력으로 잇는다', async () => {
    server.routes['GET /transport-nodes'] = () => json([])
    await open()
    await click(root().querySelector('[aria-label="시외버스"]'), '출발')
    type(overlay().querySelector('input[type="search"]'), '서울')
    await waitSearch()
    expect(sheetText()).toContain('시외버스 목록에는 서울과 속초가 없어요.')
    await click(overlay(), '금액 직접 입력')
    await enterAmount('9000')
    expect(leg('가는 편').textContent).toContain('시외버스')
    expect(text()).toContain('9,000원')
  })
})

describe('조회 결과', () => {
  it('한 수단이 실패해도 나머지를 보여 주고, 실패한 것만 다시 조회한다', async () => {
    const ok = server.routes['GET /transport-fares']
    server.routes['GET /transport-fares'] = (query) =>
      query.get('originId').startsWith('TRAIN') ? problem(502, 'PRICE_SOURCE_ERROR') : ok(query)
    await open()
    await oneWay()
    await chooseRoute('고속버스')
    await chooseRoute('기차')
    await click(root(), '기준 운임 조회')
    expect(fareNames('가는 편')).toEqual(['고속버스 우등'])
    expect(text()).toContain('기차 운임 정보를 받지 못했어요.')
    server.routes['GET /transport-fares'] = ok
    await click(leg('가는 편'), '다시 시도')
    expect(fareNames('가는 편')).toEqual(['고속버스 우등', '기차 KTX'])
    expect(server.fareCalls).toHaveLength(3)
  })

  it('먼저 온 결과부터 보여 준다', async () => {
    const slow = deferred()
    const ok = server.routes['GET /transport-fares']
    server.routes['GET /transport-fares'] = (query) => (query.get('originId').startsWith('TRAIN') ? slow.promise : ok(query))
    await open()
    await oneWay()
    await chooseRoute('고속버스')
    await chooseRoute('기차')
    await click(root(), '기준 운임 조회')
    expect(fareNames('가는 편')).toEqual(['고속버스 우등'])
    expect(text()).toContain('기차 운임을 조회하고 있어요…')
  })

  it.each([
    [503, 'PRICE_SOURCE_UNAVAILABLE', '지금은 운임을 조회할 수 없어요.'],
    [429, 'PRICE_SOURCE_LIMIT_EXCEEDED', '오늘은 더 조회할 수 없어요.'],
  ])('%i %s는 다시 시도 없이 직접 입력으로 안내한다', async (status, code, message) => {
    server.routes['GET /transport-fares'] = () => problem(status, code)
    await open()
    await oneWay()
    await chooseRoute('기차')
    await click(root(), '기준 운임 조회')
    expect(text()).toContain(message)
    expect(leg('가는 편').querySelector('.notices button')).toBeNull()
    expect(button(leg('가는 편'), '금액 직접 입력')).toBeTruthy()
  })

  it('RATE_LIMITED면 Retry-After 뒤에 다시 조회한다', async () => {
    const ok = server.routes['GET /transport-fares']
    server.routes['GET /transport-fares'] = () => problem(429, 'RATE_LIMITED', { 'Retry-After': '1' })
    await open()
    await oneWay()
    await chooseRoute('기차')
    await click(root(), '기준 운임 조회')
    expect(text()).toContain('잠시 뒤 다시 조회해요')
    expect(server.fareCalls).toHaveLength(1)
    server.routes['GET /transport-fares'] = ok
    await new Promise((resolve) => setTimeout(resolve, 1050))
    await settle()
    expect(server.fareCalls).toHaveLength(2)
    expect(fareNames('가는 편')).toEqual(['기차 KTX'])
  })

  it('참고 운임, 저장한 값, 빠진 편, 조회된 편 없음을 구분해 적는다', async () => {
    server.routes['GET /transport-fares'] = (query) =>
      json(
        query.get('originId') === 'TRAIN-서울'
          ? transportFares('TRAIN', [fareOption('KTX', 54_400, [])], {
              state: 'REFERENCE',
              basisDate: '2026-12-22',
              freshness: 'SAVED',
              incomplete: true,
            })
          : transportFares('TRAIN', []),
      )
    await open()
    await chooseRoute('기차')
    await click(root(), '기준 운임 조회')
    const outbound = leg('가는 편').textContent
    expect(outbound).toContain('참고 · 12.22(화) 기준')
    expect(outbound).toContain('12.20(일) 14:03에 저장한 값')
    expect(outbound).toContain('일부 편이 빠졌을 수 있어요.')
    expect(leg('오는 편').textContent).toContain('조회된 편이 없어요.')
    expect(text()).not.toContain('운행 없음')
  })

  it('운임을 모르는 편은 고를 수 없고 금액을 넣어야 더할 수 있다', async () => {
    server.routes['GET /transport-fares'] = () => json(transportFares('TRAIN', [fareOption('관광열차', null)]))
    await open()
    await oneWay()
    await chooseRoute('기차')
    await click(root(), '기준 운임 조회')
    expect(leg('가는 편').textContent).toContain('운임 확인 필요')
    expect(leg('가는 편').querySelector('input[type="radio"]')).toBeNull()
    expect(root().querySelector('.bar')).toBeNull()
    await click(leg('가는 편').querySelector('.rows'), '금액 직접 입력')
    await enterAmount('30000')
    await click(root(), '예산에 더하기')
    await click(overlay(), '더하기')
    expect(server.sent[0].body).toEqual({ items: [{ mode: 'TRAIN', source: 'MANUAL', amount: 30_000 }] })
  })

  it('조건을 바꾸면 고른 운임을 빼고 늦게 온 이전 응답도 버린다', async () => {
    await open()
    await pickTrain()
    expect(root().querySelector('.bar')).not.toBeNull()
    const slow = deferred()
    server.routes['GET /transport-fares'] = () => slow.promise
    const [date] = root().querySelectorAll('input[type="date"]')
    type(date, '2026-12-25')
    await settle()
    expect(root().querySelector('.bar')).toBeNull()
    await click(root(), '기준 운임 조회')
    type(date, '2026-12-26')
    await settle()
    slow.resolve(json(transportFares('TRAIN', [fareOption('늦은 답', 1)])))
    await settle()
    expect(text()).not.toContain('늦은 답')
    expect(leg('가는 편').querySelector('.rows')).toBeNull()
  })
})

describe('조회할 수 없을 때', () => {
  it.each([
    ['꺼져 있으면', () => json(priceSources('UNAVAILABLE')), '지금은 운임을 조회할 수 없어요.'],
    ['API가 없으면', () => problem(404, 'RESOURCE_NOT_FOUND'), '지금은 운임을 조회할 수 없어요.'],
    ['확인에 실패하면', () => problem(500, 'INTERNAL_ERROR'), '운임을 조회할 수 있는지 확인하지 못했어요.'],
    ['모양이 다르면', () => json({}), '운임을 조회할 수 있는지 확인하지 못했어요.'],
  ])('%s 직접 입력만으로 더할 수 있다', async (_name, response, message) => {
    server.routes['GET /price-sources'] = response
    await open()
    expect(text()).toContain(message)
    expect(text()).not.toContain('기준 운임 조회')
    await click(leg('가는 편'), '금액 직접 입력')
    overlay().querySelector('input[value="TRAIN"]').click()
    await settle()
    await enterAmount('50000')
    await click(root(), '예산에 더하기')
    await click(overlay(), '더하기')
    expect(server.sent[0].body).toEqual({ items: [{ mode: 'TRAIN', source: 'MANUAL', amount: 50_000 }] })
  })

  it('국내선은 비교에 넣지 않고 예매 링크와 직접 입력만 준다', async () => {
    await open()
    expect(root().querySelector('[role="group"][aria-label="국내선"]')).toBeNull()
    const link = [...root().querySelectorAll('a')].find((item) => item.textContent.includes('대한항공'))
    expect([link.href, link.target, link.rel]).toEqual(['https://www.koreanair.com/', '_blank', 'noopener noreferrer'])
    await click(root(), '오는 편 국내선 금액 입력')
    await enterAmount('70000')
    await click(root(), '예산에 더하기')
    await click(overlay(), '더하기')
    expect(server.sent[0].body).toEqual({ items: [{ mode: 'FLIGHT', source: 'MANUAL', amount: 70_000 }] })
  })
})

