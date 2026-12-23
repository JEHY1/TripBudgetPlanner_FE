// @vitest-environment jsdom
/** 여행을 불러오지 못했거나, 여행이 없거나, 예산이 미정이거나, 완료한 여행일 때 화면이 사실과 맞는 안내를 하는지 확인한다. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken } from '@/shared/api/client'
import { button, json, settle } from '@/test/mountPage'
import { problem } from '@/test/chatApi'
import { invitationOf, loadApp, openApp, ownerTrip, server, setUpServer } from '@/test/sharingApi'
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
const path = () => app.router.currentRoute.value.fullPath
async function press(label) {
  button(app.root, label).click()
  await settle()
}
const failing = () => problem(500, 'INTERNAL_ERROR')
const offline = () => Promise.reject(new TypeError('failed'))
const placeOf = (id, over = {}) => ({
  id,
  attractionId: id,
  performanceId: null,
  name: `장소 ${id}`,
  address: null,
  imageUrl: null,
  plannedCost: null,
  visitedOn: null,
  sortOrder: Number(id),
  removedAt: null,
  ...over,
})

describe('여행을 불러오지 못했을 때', () => {
  it.each([
    ['서버 오류', failing, '잠시 뒤 다시 시도해 주세요.'],
    ['연결 실패', offline, '인터넷 연결을 확인하고 다시 시도해 주세요.'],
  ])('%s: 내부 코드 대신 할 일을 알리고 다시 불러온다', async (_name, reply, guide) => {
    server.routes['GET /trips'] = reply
    app = await openApp('/')
    const gate = app.root.querySelector('.trip-gate')
    expect(gate.textContent).toContain('여행 정보를 불러오지 못했어요.')
    expect(gate.textContent).toContain(guide)
    expect(gate.textContent).not.toMatch(/[A-Z]+_[A-Z]+/)

    delete server.routes['GET /trips']
    await press('다시 시도')
    expect(app.root.querySelector('.trip-gate')).toBeNull()
    expect(app.text()).toContain('여행 11')
  })
})

describe('새 여행 화면은 어떻게 들어와도 여행이 있는지에 맞는다', () => {
  const invited = () => app.root.querySelector('.received') !== null
  const helper = () => app.root.querySelector('.chat-entry') !== null
  beforeEach(() => {
    server.sharing = 'AVAILABLE'
    server.received = [invitationOf('501')]
  })

  it.each([
    ['주소로 바로', async () => openApp('/trips/new')],
    [
      '홈에서',
      async () => {
        const opened = await openApp('/')
        await opened.router.push('/trips/new')
        await settle()
        return opened
      },
    ],
  ])('%s 열기', async (_name, open) => {
    app = await open()
    expect([invited(), helper()]).toEqual([false, false])
    await app.close()

    server.signedIn = true
    server.trips = []
    app = await open()
    expect([invited(), helper()]).toEqual([true, true])
  })

  it('여행이 있는지 모르면 둘 다 보여 주지 않고, 여행 만들기는 막지 않는다', async () => {
    server.routes['GET /trips'] = failing
    app = await openApp('/trips/new')
    expect(path()).toBe('/trips/new')
    expect([invited(), helper()]).toEqual([false, false])
    expect(app.root.querySelector('.trip-gate')).toBeNull()
    expect(app.root.querySelector('.name-field input')).not.toBeNull()
  })
})

describe('예산 관리의 안내', () => {
  const footnote = () => app.root.querySelector('.footnote').textContent
  const arrows = () => app.root.querySelectorAll('.alloc .chev').length

  it('바꾸려면 저장을 눌러야 한다고 알린다', async () => {
    app = await openApp('/budget')
    expect(footnote()).not.toContain('바로 저장')
    expect(footnote()).toContain('항목을 눌러 금액을 바꾼 뒤 저장을 눌러 주세요.')
    expect(arrows()).toBe(3)
  })

  it('완료한 여행에서는 누르라는 말과 화살표가 없다', async () => {
    server.trips = [ownerTrip('11', { status: 'COMPLETED', completedAt: '2020-01-02T00:00:00Z' })]
    app = await openApp('/budget')
    expect(footnote()).not.toContain('항목을 눌러')
    expect(footnote()).toContain('나의 계획이에요.')
    expect(arrows()).toBe(0)
  })
})

describe('리포트의 계획 문구', () => {
  /** @param {{ trip?: object, places?: object[], byPlace?: object[], spent?: number }} data */
  function report({ trip = {}, places = [], byPlace = [], spent = 0 }) {
    server.trips = [ownerTrip('11', trip)]
    const { budget, initialBudget } = server.trips[0]
    server.routes['GET /trips/11/places'] = () => json(places)
    server.routes['GET /trips/11/reports/summary'] = () =>
      json({
        asOf: '2020-01-01T00:00:00Z',
        spentTotal: spent,
        currentBudget: budget,
        initialBudget,
        remaining: budget === null ? null : budget - spent,
        spentRate: null,
        initialBudgetDiff: initialBudget === null ? null : spent - initialBudget,
        today: { date: '2020-01-01', amount: 0, count: 0, byCategory: [] },
        byCategory: [],
        byPlace,
        byDay: [],
        remainingDays: 1,
        dailyRecommendedAmount: null,
      })
  }
  const summary = () => app.root.querySelector('.report .summary').textContent

  it('최초 예산이 미정이면 비교하는 말을 하지 않는다', async () => {
    report({ trip: { budget: null, initialBudget: null } })
    app = await openApp('/report')
    expect(summary()).not.toContain('미정보다')
    expect(summary()).toContain('최초 예산이 미정이라 비교할 수 없어요')
  })

  it('최초 예산이 있으면 그 금액과 비교한다', async () => {
    report({ spent: 30000 })
    app = await openApp('/report')
    expect(summary()).toContain('최초 계획 100,000원보다')
    expect(summary()).toContain('70,000원 아꼈어요')
  })

  it('쓴 돈이 없는 장소에 계획 없이 쓴 돈이라고 하지 않는다', async () => {
    report({
      places: [placeOf('1'), placeOf('2', { plannedCost: 0 }), placeOf('3', { plannedCost: 5000 }), placeOf('4')],
      byPlace: [{ tripPlaceId: '4', commonCostType: null, name: '장소 4', amount: 3000, count: 1 }],
      spent: 3000,
    })
    app = await openApp('/report')
    await press('장소별')
    const notes = Object.fromEntries(
      [...app.root.querySelectorAll('.bar-row')].map((row) => [row.querySelector('.name').textContent, row.querySelector('small').textContent]),
    )
    expect(notes).toEqual({
      '장소 1': '계획 미정',
      '장소 2': '계획 0원 · 계획대로',
      '장소 3': '계획 5,000원 · 5,000원 남음',
      '장소 4': '계획 없이 쓴 돈',
    })
  })
})

describe('말투', () => {
  it('완료한 여행의 기록 화면과 홈은 ~해요로 말한다', async () => {
    server.trips = [ownerTrip('11', { status: 'COMPLETED', completedAt: '2020-01-02T00:00:00Z' })]
    app = await openApp('/record')
    expect(app.text()).toContain('‘여행 11’ 여행은 완료했어요.')
    await app.router.push('/')
    await settle()
    expect(app.text()).toContain('시연 금액은 실제 관광지 이용요금이 아니에요.')
  })

  it('화면 문구에 ~합니다와 은(는) 같은 표기가 남지 않는다', () => {
    const files = import.meta.glob(['/src/**/*.{vue,js,ts}', '!/src/**/*.test.*', '!/src/test/**'], { query: '?raw', import: 'default', eager: true })
    const found = Object.entries(files).flatMap(([file, source]) =>
      source
        .replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->|(^|\s)\/\/.*$/gm, '')
        .split('\n')
        .filter((line) => /니다|은\(는\)|이\(가\)|을\(를\)/.test(line))
        .map((line) => `${file}: ${line.trim()}`),
    )
    expect(Object.keys(files).length).toBeGreaterThan(100)
    expect(found).toEqual([])
  })
})
