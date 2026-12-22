// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useToast } from '@/shared/composables/useToast'
import { problem } from '@/test/chatApi'
import { click, open, overlay, root, server, setUpCostsPage, sheetText } from '@/test/costsPage'
import { button, json, settle, type } from '@/test/mountPage'
import {
  PERFORMANCE_CREDIT,
  amountInput,
  costPath,
  openPerformance,
  openTab,
  performanceDetail,
  placesPath,
  savedPlace,
  sentTo,
  serverBudget,
  servePerformances,
} from '@/test/performanceApi'

setUpCostsPage()
beforeEach(servePerformances)

const lost = () => Promise.reject(new TypeError('Failed to fetch'))
/** @param {Record<string, unknown>} fee @param {Record<string, unknown>} [over] */
const serveDetail = (fee, over) => (server.routes['GET /performances/7'] = () => json(performanceDetail('7', fee, over)))
/** 이미 담은 공연이 있는 여행으로 시작한다. */
function startSaved(over = {}, budget = {}) {
  const place = savedPlace('7', over)
  server.places = [place]
  server.budget = serverBudget(server.places, budget)
  useTripStore().workspaces[0].places = [place]
}
const hasSheet = () => !!overlay().querySelector('[role="dialog"]')
const addButton = () => [...overlay().querySelectorAll('button')].find((item) => item.textContent.includes('내 여행에 담기'))

describe('상세', () => {
  it('요금 원문을 글자 그대로 보여 주고, 링크는 새 창으로 연다', async () => {
    serveDetail({ text: 'R석 80,000원\n<img src=x onerror=alert(1)>', freshness: 'SAVED', checkedAt: '2026-12-20T05:03:00Z' })
    await openPerformance()
    expect(overlay().querySelector('.fee-text').textContent).toBe('R석 80,000원\n<img src=x onerror=alert(1)>')
    expect(overlay().querySelector('img')).toBeNull()
    const link = overlay().querySelector('a')
    expect(link.textContent).toContain('예매·안내 보기')
    expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer'])
    expect(sheetText()).toContain('12.20(일) 14:03에 확인한 값')
    expect(sheetText()).toContain(PERFORMANCE_CREDIT)
  })

  it('웹 주소가 아닌 링크는 만들지 않는다', async () => {
    serveDetail({}, { linkUrl: 'javascript:alert(1)' })
    await openPerformance()
    expect(overlay().querySelector('a')).toBeNull()
  })

  it.each([
    ['ENDED', '끝난 공연이에요.'],
    ['UNCONFIRMED', '지금은 확인되지 않아요.'],
  ])('%s면 새로 담지 못하고 취소라고 쓰지 않는다', async (status, message) => {
    serveDetail({}, { status })
    await openPerformance()
    expect(sheetText()).toContain(message)
    expect(sheetText()).not.toContain('취소')
    expect(addButton()).toBeUndefined()
  })

  it.each(['ENDED', 'UNCONFIRMED'])('이미 담은 공연은 %s여도 그대로 두고 비용을 바꿀 수 있다', async (status) => {
    startSaved({ plannedCost: 30_000 })
    serveDetail({}, { status })
    await openPerformance()
    expect(sheetText()).toContain('담은 내용과 예상 비용은 그대로예요.')
    expect(sheetText()).toContain('예상 비용 30,000원')
    expect(button(overlay(), '바꾸기').disabled).toBe(false)
    expect(server.sent).toEqual([])
  })

  it('완료한 여행에는 담지 못한다', async () => {
    useTripStore().workspaces[0].trip.status = 'COMPLETED'
    await openPerformance()
    expect(addButton()).toBeUndefined()
    expect(sheetText()).toContain('완료한 여행에는 담을 수 없어요.')
  })

  it('상세를 못 받으면 다시 시도하게 하고 그때까지 담지 못한다', async () => {
    const ok = server.routes['GET /performances/7']
    server.routes['GET /performances/7'] = () => problem(500, 'INTERNAL_ERROR')
    await openPerformance()
    expect(addButton()).toBeUndefined()
    server.routes['GET /performances/7'] = ok
    await click(overlay(), '다시 시도')
    expect(addButton()).toBeTruthy()
  })
})

describe('담기', () => {
  it('공연 ID만 보내고, 확인한 금액에 인원을 곱해 예상 비용으로 저장한다', async () => {
    await openPerformance()
    await click(overlay(), '내 여행에 담기')
    expect(sentTo(placesPath)[0].body).toEqual({ performanceId: '7' })
    expect(sentTo(costPath)).toHaveLength(0)
    expect(amountInput().value).toBe('20,000')
    overlay().querySelector('[aria-label="인원 늘리기"]').click()
    await settle()
    expect(sheetText()).toContain('2명 합계40,000원')
    expect(sheetText()).toContain('미정 →에서 40,000원')
    await click(overlay(), '예상 비용으로 저장')
    expect(sentTo(costPath)).toMatchObject([{ body: { plannedCost: 40_000 }, version: '"2"' }])
    expect(hasSheet()).toBe(false)
    expect(useTripStore().current.places).toMatchObject([{ performanceId: '7', attractionId: null, plannedCost: 40_000 }])
    expect(root().querySelector('.saved').textContent).toContain('담음')
  })

  it('비용은 나중에 정할 수 있고, 그러면 미정으로 남는다', async () => {
    await openPerformance()
    await click(overlay(), '내 여행에 담기')
    await click(overlay(), '나중에 정하기')
    expect(hasSheet()).toBe(false)
    expect(useTripStore().current.places[0].plannedCost).toBeNull()
  })

  it('답을 못 받으면 상세를 닫았다 열어도 같은 키와 본문으로 다시 보낸다', async () => {
    const ok = server.routes[placesPath]
    server.routes[placesPath] = lost
    await openPerformance()
    await click(overlay(), '내 여행에 담기')
    expect(sheetText()).toContain('다시 눌러도 두 번 담기지 않아요.')
    overlay().querySelector('[aria-label="닫기"]').click()
    await settle()
    server.routes[placesPath] = ok
    await click(root().querySelector('.results'), '공연 7')
    await click(overlay(), '내 여행에 담기')
    const [first, second] = sentTo(placesPath)
    expect(second).toEqual(first)
    expect(sheetText()).toContain('담았어요.')
  })

  it.each([
    [409, 'PERFORMANCE_NOT_AVAILABLE', '담을 수 없어요.'],
    [503, 'PRICE_SOURCE_UNAVAILABLE', '지금은 공연을 새로 담을 수 없어요.'],
  ])('%i %s로 거절되면 다음에는 새 키로 보낸다', async (status, code, message) => {
    const ok = server.routes[placesPath]
    server.routes[placesPath] = () => problem(status, code)
    await openPerformance()
    await click(overlay(), '내 여행에 담기')
    expect(sheetText()).toContain(message)
    server.routes[placesPath] = ok
    await click(overlay(), '내 여행에 담기')
    const [first, second] = sentTo(placesPath)
    expect(second.key).not.toBe(first.key)
    expect(second.body).toEqual(first.body)
  })

  it('저장된 옛 답을 받았는데 이미 뺀 공연이면 담긴 것으로 보지 않는다', async () => {
    server.routes[placesPath] = ({ body }) =>
      json(savedPlace(body.performanceId), 201, { ETag: '"1"', 'Idempotency-Replayed': 'true' })
    await openPerformance()
    await click(overlay(), '내 여행에 담기')
    expect(sheetText()).toContain('여행에서 빠진 공연이에요. 다시 담아 주세요.')
    expect(useTripStore().current.places).toEqual([])
  })
})

describe('예상 비용', () => {
  const openCost = async () => {
    await openPerformance()
    await click(overlay(), '바꾸기')
  }
  const save = () => click(overlay(), '예상 비용으로 저장')

  it('무료는 사용자가 확인하면 0원으로 저장한다', async () => {
    serveDetail({ text: '무료', priceState: 'FREE', sortAmount: 0, suggestions: [{ label: '무료', amount: 0 }], suggestedAmount: 0 })
    await openPerformance()
    await click(overlay(), '내 여행에 담기')
    expect(sheetText()).toContain('미정 →에서 0원(무료)')
    expect(sentTo(costPath)).toHaveLength(0)
    await save()
    expect(sentTo(costPath)[0].body).toEqual({ plannedCost: 0 })
    expect(useTripStore().current.places[0].plannedCost).toBe(0)
  })

  it('제안이 하나로 정해지지 않으면 비워 두고, 골라 넣거나 직접 고친다', async () => {
    serveDetail({
      suggestions: [
        { label: 'R석', amount: 80_000 },
        { label: null, amount: 60_000 },
      ],
      suggestedAmount: null,
    })
    await openPerformance()
    await click(overlay(), '내 여행에 담기')
    expect(amountInput().value).toBe('')
    expect(button(overlay(), '예상 비용으로 저장').disabled).toBe(true)
    await click(overlay(), 'R석')
    expect(amountInput().value).toBe('80,000')
    type(amountInput(), '75,000원')
    await settle()
    await save()
    expect(sentTo(costPath)[0].body).toEqual({ plannedCost: 75_000 })
  })

  it('더하지 않고 바꾸며, 배정하지 않은 예산은 늘어나는 금액과 견준다', async () => {
    startSaved({ plannedCost: 15_000 }, { unallocated: 5_000 })
    await openCost()
    expect(sheetText()).toContain('15,000원 →에서 20,000원')
    expect(sheetText()).not.toContain('배정하지 않은 예산보다')
    type(amountInput(), '21000')
    await settle()
    expect(sheetText()).toContain('배정하지 않은 예산보다 1,000원 많아요.')
    await save()
    expect(sentTo(costPath)[0].body).toEqual({ plannedCost: 21_000 })
  })

  it.each([
    [null, '예산을 정하면 비교해 드려요.'],
    [-10, '이미 예산보다 많이 배정했어요.'],
  ])('배정하지 않은 예산이 %s이면 안내하되 막지 않는다', async (unallocated, message) => {
    startSaved({ plannedCost: 15_000 }, { unallocated })
    await openCost()
    expect(sheetText()).toContain(message)
    expect(button(overlay(), '예상 비용으로 저장').disabled).toBe(false)
  })

  it('담은 뒤 비용 저장이 실패하면 담겼다고 알리고 비용만 다시 저장한다', async () => {
    const ok = server.routes[costPath]
    server.routes[costPath] = () => problem(500, 'INTERNAL_ERROR')
    await openPerformance()
    await click(overlay(), '내 여행에 담기')
    await save()
    expect(sheetText()).toContain('내 여행에 담겼어요. 예상 비용은 저장하지 못했어요.')
    server.routes[costPath] = ok
    await save()
    expect(sentTo(placesPath)).toHaveLength(1)
    expect(sentTo(costPath)).toHaveLength(2)
    expect(useTripStore().current.places[0].plannedCost).toBe(20_000)
  })

  it('저장은 됐는데 답만 못 받았으면 다시 읽어 확인하고 다시 저장하지 않는다', async () => {
    const ok = server.routes[costPath]
    server.routes[costPath] = (request) => (ok(request), lost())
    startSaved({ plannedCost: 15_000 })
    await openCost()
    await save()
    expect(sentTo(costPath)).toHaveLength(1)
    expect(useToast().message.value).toContain('예상 비용을 20,000원으로 정했어요.')
    expect(sheetText()).toContain('예상 비용 20,000원')
  })

  it('412면 새 전후 금액을 보여 주고, 다시 확인해야 새 버전으로 저장한다', async () => {
    startSaved({ plannedCost: 15_000 })
    await openCost()
    // 다른 곳에서 먼저 바꿨다.
    server.places = [savedPlace('7', { plannedCost: 18_000 })]
    server.budget = serverBudget(server.places, { version: 5 })
    await save()
    expect(sentTo(costPath)).toHaveLength(1)
    expect(sheetText()).toContain('그사이 여행이나 예산이 바뀌었어요.')
    expect(sheetText()).toContain('18,000원 →에서 20,000원')
    await save()
    expect(sentTo(costPath)[1]).toMatchObject({ body: { plannedCost: 20_000 }, version: '"5"' })
    expect(useTripStore().current.places[0].plannedCost).toBe(20_000)
  })

  it('412 뒤 최신 예산을 못 읽으면 다시 읽을 때까지 저장하지 못하게 한다', async () => {
    startSaved({ plannedCost: 15_000 })
    await openCost()
    const readBudget = server.routes['GET /trips/t-1/budget']
    server.routes[costPath] = () => problem(412, 'VERSION_CONFLICT')
    server.routes['GET /trips/t-1/budget'] = () => problem(500, 'INTERNAL_ERROR')
    await save()
    expect(sheetText()).toContain('최신 예산을 불러오지 못해')
    expect(button(overlay(), '예상 비용으로 저장').disabled).toBe(true)
    server.routes['GET /trips/t-1/budget'] = readBudget
    await click(overlay(), '다시 시도')
    expect(button(overlay(), '예상 비용으로 저장').disabled).toBe(false)
  })

  // 완료하면 여행 버전도 올라 서버가 412로 먼저 답한다.
  it('저장하는 사이 여행이 완료됐으면 비용을 바꾸지 못하게 하고 알린다', async () => {
    startSaved({ plannedCost: 15_000 })
    await openCost()
    server.routes[costPath] = () => {
      server.trip.trip.status = 'COMPLETED'
      return problem(412, 'VERSION_CONFLICT')
    }
    await save()
    expect(sheetText()).toContain('여행이 완료돼 예상 비용을 바꿀 수 없어요.')
    expect(sheetText()).toContain('예상 비용 15,000원')
    expect(sheetText()).not.toContain('바꾸기')
  })

  it('저장하는 사이 여행에서 빠졌으면 알리고 다시 담을 수 있게 한다', async () => {
    startSaved({ plannedCost: 15_000 })
    await openCost()
    server.places = []
    server.budget = serverBudget([], { version: 5 })
    await save()
    expect(sheetText()).toContain('그사이 이 공연이 여행에서 빠졌어요.')
    expect(addButton()).toBeTruthy()
  })
})

it('공연 탭에서 소비를 기록하면 그 공연을 고른 채로 연다', async () => {
  startSaved()
  await open()
  await openTab()
  await click(root().querySelector('.results'), '공연 7')
  await click(overlay(), '이곳에서 쓴 돈 기록')
  expect(server.router.currentRoute.value.fullPath).toBe('/record?place=tp-1')
})
