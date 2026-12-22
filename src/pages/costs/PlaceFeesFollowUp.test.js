// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useDraftStore } from '@/domains/auth/stores/draftStore'
import { MAX_FOLLOW_UPS } from '@/domains/place/composables/usePlaceFees'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { deferred, problem } from '@/test/chatApi'
import { click, leave, open, root, server, setUpCostsPage, text } from '@/test/costsPage'
import { button, json, settle, type } from '@/test/mountPage'
import { openTab, performancePage, savedPlace } from '@/test/performanceApi'
import {
  attractionPlace,
  feeItem,
  feeNames,
  feeRows,
  openFees,
  placeFees,
  rowText,
  serveReplies,
  servePlaceFees,
  setHidden,
  waitingItem,
} from '@/test/placeFeeApi'
import { priceSources } from '@/test/transportApi'

setUpCostsPage()
beforeEach(servePlaceFees)
afterEach(() => setHidden(false))

const results = () => root().querySelector('.results')
const status = () => results().querySelector('[role="status"]').textContent
const waitPeriod = async () => {
  await new Promise((resolve) => setTimeout(resolve, 320))
  await settle()
}
async function setTo(date) {
  type(root().querySelectorAll('.panel:last-child input[type="date"]')[1], date)
  await waitPeriod()
}

describe('이어 받기', () => {
  const first = () => placeFees([feeItem(1, 5_000), waitingItem(2), waitingItem(3)])

  it('이어 받는 동안 순서를 지키고, 끝나면 서버 순서로 바꾼다', async () => {
    const last = deferred()
    serveReplies([first(), placeFees([feeItem(2, 1_000), feeItem(1, 5_000), waitingItem(3)]), () => last.promise])
    await openFees()
    await settle()
    expect(server.feeCalls).toHaveLength(3)
    expect(new Set(server.feeCalls.map((call) => JSON.stringify(call))).size).toBe(1)
    expect(feeNames()).toEqual(['장소 1', '장소 2', '장소 3'])
    expect(rowText(1)).toContain('1,000원부터')
    expect(text()).toContain('3곳 중 2곳을 확인했어요.')
    expect(status()).toBe('나머지 장소의 요금을 이어서 확인하고 있어요.')
    last.resolve(json(placeFees([feeItem(3, 0), feeItem(2, 1_000), feeItem(1, 5_000)])))
    await settle()
    expect(feeNames()).toEqual(['장소 3', '장소 2', '장소 1'])
    expect(status()).toBe('3곳 중 3곳의 금액을 확인했어요.')
    expect(server.feeCalls).toHaveLength(3)
  })

  it('두 번 이어서 진전이 없으면 멈추고, 눌러야 이어서 확인한다', async () => {
    serveReplies([first()])
    await openFees()
    await settle()
    await settle()
    expect(server.feeCalls).toHaveLength(3)
    expect(text()).toContain('아직 확인하지 못한 곳이 2곳 있어요.')
    expect(rowText(1)).toContain('아직 요금을 확인하지 못했어요.')
    serveReplies([placeFees([feeItem(1, 5_000), feeItem(2), feeItem(3)])])
    await click(results(), '이어서 확인')
    expect(server.feeCalls).toHaveLength(4)
    expect(document.activeElement.id).toBe('fees-title')
    expect(text()).not.toContain('이어서 확인')
  })

  it('진전이 있어도 정한 횟수까지만 저절로 이어 받는다', async () => {
    const numbers = Array.from({ length: 12 }, (_, index) => index + 1)
    let done = 0
    serveReplies([() => json(placeFees(numbers.map((number) => (number <= done ? feeItem(number) : waitingItem(number))), done++))])
    await openFees()
    for (let round = 0; round < 6; round++) await settle()
    expect(server.feeCalls).toHaveLength(1 + MAX_FOLLOW_UPS)
    expect(button(results(), '이어서 확인')).toBeTruthy()
  })

  it('서버가 기다릴 시간을 주지 않으면 저절로 이어 받지 않는다', async () => {
    serveReplies([{ ...first(), retryAfterSeconds: null }])
    await openFees()
    await settle()
    expect(server.feeCalls).toHaveLength(1)
    expect(button(results(), '이어서 확인')).toBeTruthy()
  })

  it.each([
    ['다른 탭으로 가면', () => openTab('교통'), () => openTab('입장료')],
    ['앱이 가려지면', () => setHidden(true), () => setHidden(false)],
  ])('%s 멈추고, 돌아오면 이어 받는다', async (_name, away, back) => {
    const slow = deferred()
    serveReplies([() => slow.promise, placeFees([feeItem(1), feeItem(2), feeItem(3)])])
    await openFees()
    await away()
    slow.resolve(json(first()))
    await settle()
    await settle()
    expect(server.feeCalls).toHaveLength(1)
    await back()
    await settle()
    expect(server.feeCalls).toHaveLength(2)
    expect(feeNames()).toHaveLength(3)
  })

  it('화면을 떠나면 더 보내지 않는다', async () => {
    const slow = deferred()
    serveReplies([() => slow.promise])
    await openFees()
    leave()
    slow.resolve(json(first()))
    await settle()
    await settle()
    expect(server.feeCalls).toHaveLength(1)
  })

  it('기간을 바꾸면 이전 요청을 멈추고 늦게 온 응답을 버린다', async () => {
    const slow = deferred()
    serveReplies([() => slow.promise, placeFees([feeItem(2, 2_000)])])
    await openFees()
    await setTo('2026-12-25')
    slow.resolve(json(first()))
    await settle()
    await settle()
    expect(server.feeCalls.map((call) => call.to)).toEqual(['2026-12-26', '2026-12-25'])
    expect(feeNames()).toEqual(['장소 2'])
    expect(useTripStore().trip.endDate).toBe('2026-12-26')
  })

  it('이어 받다가 실패하면 받은 목록을 남기고 다시 시도하게 한다', async () => {
    serveReplies([first(), () => problem(500, 'INTERNAL_ERROR')])
    await openFees()
    await settle()
    expect(feeNames()).toHaveLength(3)
    expect(text()).toContain('요금 안내를 불러오지 못했어요.')
    expect(server.feeCalls).toHaveLength(2)
    serveReplies([placeFees([feeItem(1), feeItem(2), feeItem(3)])])
    await click(results(), '다시 시도')
    expect(text()).not.toContain('불러오지 못했어요')
  })

  it('FAILED는 저절로 다시 부르지 않고 눌러야 다시 시도한다', async () => {
    serveReplies([placeFees([feeItem(1), waitingItem(2, 'FAILED')]), placeFees([feeItem(1), feeItem(2)])])
    await openFees()
    await settle()
    expect(server.feeCalls).toHaveLength(1)
    expect(text()).toContain('1곳의 요금을 불러오지 못했어요. 10분쯤 뒤에 다시 시도해 주세요.')
    await click(results(), '다시 시도')
    expect(server.feeCalls).toHaveLength(2)
    expect(rowText(1)).toContain('1,000원부터')
  })
})

describe('다시 시도해도 실패하면', () => {
  const failed = () => placeFees([feeItem(1), waitingItem(2, 'FAILED')])
  const later = '아직 1곳의 요금을 불러오지 못했어요. 10분쯤 뒤에 다시 시도해 주세요.'

  it('누를 때마다 눌렸다는 것과 아직 안 된다는 것을 알리고, 직접 넣을 수 있다', async () => {
    serveReplies([failed()])
    await openFees()
    await click(results(), '다시 시도')
    expect(text()).toContain(`다시 시도했지만 ${later}`)
    expect(status()).toContain(`다시 시도했지만 ${later}`)
    await click(results(), '다시 시도')
    expect(text()).toContain(`2번 다시 시도했지만 ${later}`)
    expect(server.feeCalls).toHaveLength(3)
    expect(button(feeRows()[1], '직접 입력')).toBeTruthy()
  })

  it('기간을 바꾸면 다시 시도한 횟수를 처음부터 센다', async () => {
    serveReplies([failed()])
    await openFees()
    await click(results(), '다시 시도')
    await setTo('2026-12-25')
    expect(text()).toContain('1곳의 요금을 불러오지 못했어요. 10분쯤 뒤에')
    expect(text()).not.toContain('다시 시도했지만')
  })
})

describe('기간', () => {
  it('14일이 넘는 여행은 앞의 14일로 시작하고, 넘게 고르면 부르지 않는다', async () => {
    useTripStore().workspaces[0].trip.endDate = '2027-01-20'
    await openFees()
    expect(server.feeCalls).toEqual([{ from: '2026-12-24', to: '2027-01-06' }])
    await setTo('2027-01-07')
    expect(text()).toContain('마지막 날을 1.6(수)까지로 골라 주세요.')
    expect(server.feeCalls).toHaveLength(1)
    expect(feeRows()).toEqual([])
  })

  it('지난 여행은 오늘부터 확인한다', async () => {
    Object.assign(useTripStore().workspaces[0].trip, { startDate: '2026-12-01', endDate: '2026-12-03', status: 'ONGOING' })
    await openFees()
    expect(server.feeCalls).toEqual([{ from: '2026-12-22', to: '2026-12-24' }])
    expect(text()).toContain('여행 기간이 지나 오늘부터 확인해요.')
  })

  it('로그인이 만료됐다가 돌아오면 입장료 탭과 기간을 이어서 쓴다', async () => {
    await openFees()
    await setTo('2026-12-25')
    useDraftStore().capture('user-a', '/costs')
    leave()
    await open()
    expect(root().querySelector('[aria-selected="true"]').textContent.trim()).toBe('입장료')
    expect(server.feeCalls.at(-1)).toEqual({ from: '2026-12-24', to: '2026-12-25' })
  })
})

it('공연 탭에서 담은 공연은 입장료 탭으로 돌아올 때 목록에 더한다', async () => {
  server.routes['GET /price-sources'] = () =>
    json({ ...priceSources(), performance: { status: 'AVAILABLE' }, placeFee: { status: 'AVAILABLE' } })
  server.routes['GET /performances'] = () => json(performancePage([]))
  await openFees()
  await openTab('공연')
  serveReplies([placeFees([feeItem(1), feeItem(2, 2_000, { attractionId: null, performanceId: '7' })])])
  useTripStore().workspaces[0].places = [attractionPlace(1), savedPlace('7', { id: 'tp-2' })]
  await settle()
  expect(server.feeCalls).toHaveLength(1)
  await openTab('입장료')
  expect(server.feeCalls).toHaveLength(2)
  expect(feeNames()).toHaveLength(2)
})
