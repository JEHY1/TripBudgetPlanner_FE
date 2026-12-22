// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { useDraftStore } from '@/domains/auth/stores/draftStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { deferred, problem } from '@/test/chatApi'
import { click, leave, leg, open, overlay, pickTrain, root, server, setUpCostsPage, text } from '@/test/costsPage'
import { json, settle, type } from '@/test/mountPage'
import { PERFORMANCE_CREDIT, openTab, performance, performancePage, savedPlace, servePerformances } from '@/test/performanceApi'
import { priceSources } from '@/test/transportApi'

setUpCostsPage()
beforeEach(servePerformances)

const results = () => root().querySelector('.results')
const names = () => [...results().querySelectorAll('li .name b')].map((item) => item.textContent)
const dates = () => [...root().querySelectorAll('.panel:last-child input[type="date"]')]
const waitSearch = async () => {
  await new Promise((resolve) => setTimeout(resolve, 320))
  await settle()
}
async function openSearch() {
  await open()
  await openTab()
}

describe('보여 줄지', () => {
  it.each([
    ['꺼져 있으면', () => json({ ...priceSources(), performance: { status: 'UNAVAILABLE' } })],
    ['교통만 있는 서버면', () => json(priceSources())],
    ['API가 없는 서버면', () => problem(404, 'RESOURCE_NOT_FOUND')],
    ['확인에 실패하면', () => problem(500, 'INTERNAL_ERROR')],
  ])('%s 교통 화면만 보여 주고 공연을 부르지 않는다', async (_name, reply) => {
    server.routes['GET /price-sources'] = reply
    await open()
    expect(root().querySelector('[role="tab"]')).toBeNull()
    expect(root().querySelector('h1').textContent).toBe('교통비 비교')
    expect(text()).not.toContain('공연')
    expect(leg('가는 편')).toBeTruthy()
    expect(server.searches).toEqual([])
  })

  it('켜져 있으면 탭을 보여 주고, 공연 탭을 열 때 처음 찾는다', async () => {
    await open()
    expect(root().querySelector('h1').textContent).toBe('비용 찾기')
    expect(server.searches).toEqual([])
    await openTab()
    expect(server.searches).toEqual([{ from: '2026-12-24', to: '2026-12-26', page: '0', size: '20', regionId: '39' }])
  })

  it('탭을 오가도 교통에서 고른 금액과 공연 결과가 남는다', async () => {
    await open()
    await pickTrain()
    await openTab()
    await openTab('교통')
    expect(text()).toContain('가는 편 · 1명54,400원')
    await openTab()
    expect(names()).toEqual(['공연 7'])
    expect(server.searches).toHaveLength(1)
    expect(server.fareCalls).toHaveLength(1)
  })
})

describe('찾기', () => {
  it('서버 순서와 금액 상태를 그대로 보여 주고, 한계와 출처를 알린다', async () => {
    server.routes['GET /performances'] = () =>
      json(
        performancePage(
          [
            performance('3', { priceState: 'FREE', sortAmount: 0 }),
            performance('1'),
            performance('2', { priceState: 'UNKNOWN', sortAmount: null }),
            performance('4', { priceState: 'UNCHECKED', sortAmount: null }),
          ],
          { unknownCount: 1, uncheckedCount: 1 },
        ),
      )
    await openSearch()
    expect(names()).toEqual(['공연 3', '공연 1', '공연 2', '공연 4'])
    expect([...results().querySelectorAll('.price b')].map((item) => item.textContent)).toEqual([
      '무료',
      '20,000원부터',
      '요금 확인 필요',
      '요금 확인 필요',
    ])
    expect(text()).toContain('모든 공연이 나오지는 않아요')
    expect(text()).toContain('요금을 확인해야 하는 2개는 뒤쪽에 있어요.')
    expect(text()).toContain(PERFORMANCE_CREDIT)
    expect(text()).not.toMatch(/최저가|가장 싼/)
  })

  it('인원을 늘리면 1명 금액과 합계를 함께 보여 준다', async () => {
    await openSearch()
    root().querySelector('.panel:last-child [aria-label="인원 늘리기"]').click()
    await settle()
    expect(results().textContent).toContain('20,000원부터')
    expect(results().textContent).toContain('2명 40,000원부터')
  })

  it('14일이 넘는 여행은 앞의 14일로 찾고, 넘게 고르면 부르지 않는다', async () => {
    useTripStore().workspaces[0].trip.endDate = '2027-01-20'
    await openSearch()
    expect(server.searches[0]).toMatchObject({ from: '2026-12-24', to: '2027-01-06' })
    expect(text()).toContain('한 번에 14일까지 찾아요.')
    type(dates()[1], '2027-01-07')
    await waitSearch()
    expect(text()).toContain('마지막 날을 1.6(수)까지로 골라 주세요.')
    expect(names()).toEqual([])
    expect(server.searches).toHaveLength(1)
    expect(useTripStore().trip.endDate).toBe('2027-01-20')
  })

  it('다 모으지 못한 날짜가 있으면 알린다', async () => {
    server.routes['GET /performances'] = () => json(performancePage([], { collectedThrough: '2026-12-25' }))
    await openSearch()
    expect(text()).toContain('12.25 뒤는 아직 다 모으지 못한 날짜예요.')
    expect(text()).toContain('이 조건으로 등록된 공연을 찾지 못했어요.')
    expect(text()).toContain('모든 공연이 나오지는 않아요')
  })

  it('조건을 바꾼 뒤 늦게 온 이전 응답은 버린다', async () => {
    const slow = deferred()
    const ok = server.routes['GET /performances']
    server.routes['GET /performances'] = (query) =>
      query.get('regionId') ? (ok(query), slow.promise) : json(performancePage([performance('9')]))
    await openSearch()
    const select = root().querySelector('select')
    select.value = ''
    select.dispatchEvent(new Event('change'))
    await waitSearch()
    slow.resolve(json(performancePage([performance('1')])))
    await settle()
    expect(names()).toEqual(['공연 9'])
  })

  it('실패하면 다시 시도할 수 있고, 기능이 꺼졌으면 담은 것은 그대로라고 알린다', async () => {
    const ok = server.routes['GET /performances']
    server.routes['GET /performances'] = () => problem(503, 'PRICE_SOURCE_UNAVAILABLE')
    await openSearch()
    expect(text()).toContain('지금은 공연 정보를 볼 수 없어요. 담은 공연과 예산은 그대로예요.')
    server.routes['GET /performances'] = ok
    await click(results(), '다시 시도')
    expect(names()).toEqual(['공연 7'])
  })

  it('이미 담은 공연을 표시한다. 번호가 같은 관광지는 담은 공연이 아니다', async () => {
    useTripStore().workspaces[0].places = [savedPlace(null, { attractionId: '7' })]
    await openSearch()
    expect(results().querySelector('.saved')).toBeNull()
    leave()
    useTripStore().workspaces[0].places = [savedPlace('7')]
    await openSearch()
    expect(results().querySelector('.saved').textContent).toContain('담음')
  })
})

describe('더 보기', () => {
  const page = (number, items) => performancePage(items, { page: number, totalElements: 3, totalPages: 2 })

  it('이어 붙이고 겹친 공연은 한 번만 보여 준다. 끝이면 버튼이 없다', async () => {
    server.routes['GET /performances'] = (query) =>
      json(query.get('page') === '0' ? page(0, [performance('1'), performance('2')]) : page(1, [performance('2'), performance('3')]))
    await openSearch()
    await click(results(), '더 보기')
    expect(names()).toEqual(['공연 1', '공연 2', '공연 3'])
    expect(results().querySelector('.more')).toBeNull()
  })

  it('실패해도 앞의 목록을 남기고 같은 쪽을 다시 받는다', async () => {
    const pages = []
    let broken = true
    server.routes['GET /performances'] = (query) => {
      pages.push(query.get('page'))
      if (query.get('page') === '0') return json(page(0, [performance('1')]))
      return broken ? problem(500, 'INTERNAL_ERROR') : json(page(1, [performance('2')]))
    }
    await openSearch()
    await click(results(), '더 보기')
    expect(names()).toEqual(['공연 1'])
    expect(text()).toContain('더 불러오지 못했어요.')
    broken = false
    await click(results(), '다시 시도')
    expect(names()).toEqual(['공연 1', '공연 2'])
    expect(pages).toEqual(['0', '1', '1'])
  })

  it('받는 사이 조건을 바꾸면 늦게 온 쪽을 붙이지 않는다', async () => {
    const slow = deferred()
    server.routes['GET /performances'] = (query) => {
      if (query.get('page') === '1') return slow.promise
      return json(page(0, [performance(query.get('keyword') ? '5' : '1')]))
    }
    await openSearch()
    await click(results(), '더 보기')
    type(root().querySelector('input[type="search"]'), '다섯')
    await waitSearch()
    slow.resolve(json(page(1, [performance('2')])))
    await settle()
    expect(names()).toEqual(['공연 5'])
    expect(results().querySelector('.more').disabled).toBe(false)
  })
})

it('로그인이 만료됐다가 돌아오면 공연 탭과 조건, 교통에서 고른 금액을 이어서 쓴다', async () => {
  await open()
  await pickTrain()
  await openTab()
  type(root().querySelector('input[type="search"]'), '햄릿')
  await waitSearch()
  useDraftStore().capture('user-a', '/costs')
  leave()
  await open()
  expect(root().querySelector('[aria-selected="true"]').textContent.trim()).toBe('공연')
  expect(server.searches.at(-1)).toMatchObject({ keyword: '햄릿' })
  await openTab('교통')
  expect(text()).toContain('54,400원')
  expect(overlay().textContent).toBe('')
})
