// @vitest-environment jsdom
/** 소비 내역을 불러오지 못했을 때 내역과 홈이 0원이나 기록 없음으로 보이지 않는지 확인한다. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken } from '@/shared/api/client'
import { button, json, settle } from '@/test/mountPage'
import { problem } from '@/test/chatApi'
import { callsOf, expenseOf, loadApp, ME, openApp, ownerTrip, server, setUpServer } from '@/test/sharingApi'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useToast } from '@/shared/composables/useToast'

let app
beforeAll(loadApp, 60_000)
beforeEach(() => {
  setUpServer()
  Element.prototype.scrollIntoView = () => undefined
  Element.prototype.scrollTo = () => undefined
  useToast().message.value = null
  server.trips = [ownerTrip('11')]
})
afterEach(async () => {
  await app?.close()
  app = undefined
  setAccessToken(null)
  vi.unstubAllGlobals()
})
async function press(label) {
  button(app.root, label).click()
  await settle()
}
const failing = () => problem(500, 'INTERNAL_ERROR')

describe('내역 화면', () => {
  const NO_RECORD = /아직 기록이 없어요|조건에 맞는 소비 기록이 없어요/

  it('0원과 기록 없음 대신 안내와 다시 시도만 보여 주고, 다시 받으면 내역을 보여 준다', async () => {
    server.routes['GET /trips/11/expenses'] = failing
    app = await openApp('/history')
    const history = app.root.querySelector('.history')
    expect(history.textContent).toContain('소비 내역을 불러오지 못했어요.')
    expect(history.textContent).not.toContain('0원')
    expect(history.textContent).not.toMatch(NO_RECORD)
    expect([...history.querySelectorAll('button, input')].map((item) => item.textContent)).toEqual(['다시 시도'])

    delete server.routes['GET /trips/11/expenses']
    server.expenses['11'] = [expenseOf('e1')]
    await press('다시 시도')
    expect(history.querySelector('.amount').textContent).toBe('12,000원')
    expect(history.querySelectorAll('.group')).toHaveLength(1)
    expect(history.querySelector('[role="alert"]')).toBeNull()
  })

  it('이미 받아 둔 내역은 숨기지 않고, 합계가 전체가 아닐 수 있다고 알린다', async () => {
    server.expenses['11'] = [expenseOf('e1')]
    app = await openApp('/history')
    server.routes['GET /trips/11/expenses'] = failing
    await useTripStore().refreshExpenses().catch(() => undefined)
    await settle()
    expect(app.text()).toContain('최신 소비 내역을 불러오지 못했어요. 합계가 전체가 아닐 수 있어요.')
    expect(app.root.querySelectorAll('.group')).toHaveLength(1)
    expect(app.root.querySelector('.history .amount').textContent).toBe('12,000원')
    expect(app.root.querySelector('.search')).not.toBeNull()
  })

  it('이 기기에만 저장된 기록이 있다는 안내는 숨기지 않는다', async () => {
    localStorage.setItem(
      `enjoytrip:trip-data:v2:${ME.id}`,
      JSON.stringify({
        currentId: '11',
        extras: { 11: { removedPlaces: [], pendingExpenses: [{ expense: expenseOf('local'), idempotencyKey: 'k', request: null, lastError: null }] } },
      }),
    )
    server.routes['GET /trips/11/expenses'] = failing
    app = await openApp('/history')
    expect(app.text()).toContain('이 기기에만 저장된 기록 1건')
    expect(app.root.querySelector('.history').textContent).not.toContain('0원')
  })

  it('영수증 목록만 실패하면 내역과 합계를 그대로 보여 준다', async () => {
    server.expenses['11'] = [expenseOf('e1')]
    server.routes['GET /trips/11/receipts'] = failing
    app = await openApp('/history')
    expect(callsOf('GET /trips/11/receipts')).toHaveLength(1)
    expect(app.root.querySelector('.history .amount').textContent).toBe('12,000원')
    expect(app.root.querySelectorAll('.group')).toHaveLength(1)
    expect(app.root.querySelector('.history [role="alert"]')).toBeNull()
  })

  it('정말 기록이 없으면 0원과 기록 없음을 보여 준다', async () => {
    app = await openApp('/history')
    expect(app.root.querySelector('.history .amount').textContent).toBe('0원')
    expect(app.root.querySelector('.history').textContent).toMatch(NO_RECORD)
  })
})

describe('홈', () => {
  const card = () => app.root.querySelector('.home .summary')
  const recent = () => app.root.querySelector('.home .recent')
  const place = { id: '1', attractionId: '1', performanceId: null, name: '첨성대', address: null, imageUrl: null, plannedCost: 5000, visitedOn: null, sortOrder: 1, removedAt: null }
  beforeEach(() => {
    server.routes['GET /trips/11/places'] = () => json([place])
  })

  it('쓴 돈으로 계산하는 금액과 기록 없음을 보여 주지 않고, 다시 받으면 보여 준다', async () => {
    server.routes['GET /trips/11/expenses'] = failing
    app = await openApp('/')
    // 따로 받아 온 예산만 숫자로 남는다.
    expect(card().textContent.match(/[\d,]+원/g)).toEqual(['100,000원'])
    expect(card().textContent).toContain('예산 100,000원')
    expect(card().textContent).toContain('쓴 돈 알 수 없어요')
    expect(recent().textContent).toContain('소비 내역을 불러오지 못했어요.')
    expect(recent().textContent).not.toMatch(/아직 기록한 소비가 없어요|0건/)
    expect(app.root.querySelector('.places .amounts').textContent).toBe('예상 비용 5,000원')

    delete server.routes['GET /trips/11/expenses']
    server.expenses['11'] = [expenseOf('e1')]
    await press('다시 시도')
    expect(card().querySelector('.amount').textContent).toBe('88,000원')
    expect(recent().textContent).toContain('전체 1건')
    expect(recent().querySelector('[role="alert"]')).toBeNull()
    expect(app.root.querySelector('.places .amounts').textContent).toBe('0 / 5,000원')
  })

  it('예산이 미정이면 쓴 돈을 모른다고만 한다', async () => {
    server.trips = [ownerTrip('11', { budget: null, initialBudget: null })]
    server.routes['GET /trips/11/expenses'] = failing
    app = await openApp('/')
    expect(card().textContent).toContain('지금까지 쓴 돈')
    expect(card().textContent).toContain('예산 미정')
    expect(card().textContent).not.toMatch(/\d원/)
  })

  it('이미 받아 둔 내역은 보여 주고, 합계가 전체가 아닐 수 있다고 알린다', async () => {
    server.expenses['11'] = [expenseOf('e1')]
    app = await openApp('/')
    server.routes['GET /trips/11/expenses'] = failing
    await useTripStore().refreshExpenses().catch(() => undefined)
    await settle()
    expect(card().querySelector('.amount').textContent).toBe('88,000원')
    expect(card().textContent).toContain('합계가 전체가 아닐 수 있어요.')
    expect(recent().textContent).toContain('최신 소비 내역을 불러오지 못했어요.')
    expect(recent().textContent).toContain('12,000원')
  })

  it('정말 기록이 없으면 그대로 0원과 기록 없음을 보여 준다', async () => {
    app = await openApp('/')
    expect(card().textContent).toContain('쓴 돈 0원')
    expect(recent().textContent).toContain('아직 기록한 소비가 없어요.')
    expect(recent().querySelector('[role="alert"]')).toBeNull()
  })
})
