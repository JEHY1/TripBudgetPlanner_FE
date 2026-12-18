// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createWebHistory, type Router } from 'vue-router'
import RecordPage from './RecordPage.vue'
import NewTripPage from '@/pages/new-trip/NewTripPage.vue'
import { installSessionExpiredHandler } from '@/app/sessionExpiry'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { DRAFT_STORAGE_KEY } from '@/domains/auth/stores/draftStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { configureSessionExpiredHandler, setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, type, usePinia } from '@/test/mountPage'

const USER = { id: 'user-a', loginId: 'a', nickname: 'A' }
const EXPENSE = {
  id: 'e-1',
  tripId: 't-1',
  tripPlaceId: null,
  placeName: null,
  merchantName: '가상식당',
  receiptId: null,
  category: 'etc',
  amount: 5000,
  spentOn: '2020-01-01',
  memo: '',
  createdAt: '2020-01-01T00:00:00Z',
  updatedAt: '2020-01-01T00:00:00Z',
  version: 3,
}
const TRIP = {
  id: 't-1',
  name: '경주',
  regionId: null,
  status: 'ONGOING',
  startDate: '2020-01-01',
  endDate: '2020-01-02',
  budget: null,
  initialBudget: null,
  completedAt: null,
  version: 1,
}

let router: Router
let page: Awaited<ReturnType<typeof mountPages>>
let requests: Array<{ method: string; body: Record<string, unknown> }>
let unauthorized: boolean

function openTrip() {
  const trips = useTripStore()
  trips.setOwner(USER.id)
  trips.regions = [{ id: 'r-1', code: '1', name: '서울', parentId: null }]
  trips.workspaces = [
    { trip: { ...TRIP }, places: [], removedPlaces: [], expenses: [{ ...EXPENSE }], budget: null },
  ] as unknown as typeof trips.workspaces
  trips.currentId = 't-1'
}

async function open(path: string) {
  await router.push(path)
  await settle()
}
async function travel(delta: number) {
  window.history.go(delta)
  await new Promise((resolve) => setTimeout(resolve, 20))
  await settle()
}
async function press(text: string, root: ParentNode = page.root) {
  button(root, text).click()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await settle()
}
const url = () => window.location.pathname + window.location.search
const asking = () => page.overlay.textContent?.includes('작성을 그만둘까요?') ?? false
const memo = () => page.root.querySelector<HTMLInputElement>('[data-field="memo"]')!

beforeEach(async () => {
  usePinia()
  sessionStorage.clear()
  requests = []
  unauthorized = false
  Element.prototype.scrollIntoView = () => undefined
  vi.stubGlobal(
    'fetch',
    vi.fn(async (address: string, init: RequestInit = {}) => {
      const method = init.method ?? 'GET'
      if (address.endsWith('/auth/refresh')) return json({ code: 'UNAUTHORIZED' }, 401)
      if (address.endsWith('/auth/login')) return json({ accessToken: 'new', tokenType: 'Bearer', expiresIn: 900, user: USER })
      if (unauthorized) return json({ code: 'UNAUTHORIZED' }, 401)
      if (method === 'POST' || method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        requests.push({ method, body })
        return address.endsWith('/trips')
          ? json({ ...TRIP, ...body, id: 't-2', status: 'PLANNING' }, 201)
          : json({ ...EXPENSE, ...body, memo: body.memo ?? '', id: method === 'POST' ? 'e-2' : 'e-1' })
      }
      return json({ code: 'RESOURCE_NOT_FOUND' }, 404)
    }),
  )
  useAuthStore().user = USER
  setAccessToken('token')
  openTrip()
  router = createTestRouter({ record: RecordPage, 'new-trip': NewTripPage }, createWebHistory())
  installSessionExpiredHandler(router)
  page = await mountPages(router, '/')
})

afterEach(() => {
  page.unmount()
  router.options.history.destroy()
  setAccessToken(null)
  configureSessionExpiredHandler(() => undefined)
  vi.unstubAllGlobals()
})

describe('소비 기록의 단계와 브라우저 뒤로 가기', () => {
  async function toStep2() {
    await open('/record')
    await press('+1만')
    await press('다음')
    type(memo(), '점심')
    await settle()
  }

  it('뒤로 가면 이전 단계로, 앞으로 가면 다음 단계로 가고 입력이 남는다', async () => {
    await toStep2()
    expect(url()).toBe('/record?step=2')
    await travel(-1)
    expect(url()).toBe('/record')
    expect(page.root.querySelector('.amount')?.textContent).toBe('10,000원')
    await travel(1)
    expect(url()).toBe('/record?step=2')
    expect(memo().value).toBe('점심')
  })

  it('첫 단계에서 나갈 때 작성 중이면 묻고, 계속 쓰면 그대로, 나가면 떠난다', async () => {
    await toStep2()
    await travel(-1)
    await travel(-1)
    expect(asking()).toBe(true)
    expect(url()).toBe('/record')
    await press('계속 작성하기', page.overlay)
    expect(asking()).toBe(false)
    expect(page.root.querySelector('.amount')?.textContent).toBe('10,000원')

    await travel(-1)
    await press('나가기', page.overlay)
    expect(url()).toBe('/')
    // 버린 내용은 앞으로 가기로 되살아나지 않고, 빈 채로 다음 단계에 들어갈 수도 없다.
    await travel(1)
    expect(page.root.querySelector('.amount')?.textContent).toBe('0원')
    await travel(1)
    expect(url()).toBe('/record')
  })

  it('작성한 것이 없으면 묻지 않는다', async () => {
    await open('/record')
    await travel(-1)
    expect(asking()).toBe(false)
    expect(url()).toBe('/')
  })

  it('저장한 뒤 뒤로 가면 입력 화면이 아니라 들어오기 전 화면이다', async () => {
    await toStep2()
    await press('교통비')
    await press('기록하기')
    expect(url()).toBe('/done?type=record&id=e-2')
    await travel(-1)
    expect(url()).toBe('/')
    expect(asking()).toBe(false)
    expect(requests).toHaveLength(1)
    expect(requests[0].body).not.toHaveProperty('merchantName')
  })

  it('새로고침하면 작성하던 단계와 내용을 되살린다', async () => {
    await toStep2()
    window.dispatchEvent(new Event('pagehide'))
    expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).toContain('점심')

    // 새 문서: 메모리는 비고 주소·기록·sessionStorage만 남는다.
    page.unmount()
    usePinia()
    useAuthStore().user = USER
    openTrip()
    page = await mountPages(router, '/record?step=2')
    expect(memo().value).toBe('점심')
    expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()
    await travel(-1)
    expect(page.root.querySelector('.amount')?.textContent).toBe('10,000원')
  })

  it('작성한 것이 없으면 새로고침용으로 보관하지 않는다', async () => {
    await open('/record')
    window.dispatchEvent(new Event('pagehide'))
    expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()
  })

  it('세션이 만료되면 묻지 않고 로그인으로 보내고, 돌아오면 같은 단계에서 이전 단계로도 갈 수 있다', async () => {
    await toStep2()
    await press('교통비')
    unauthorized = true
    await press('기록하기')
    expect(asking()).toBe(false)
    expect(router.currentRoute.value.query).toEqual({ redirect: '/record?step=2', session: 'expired' })

    unauthorized = false
    await useAuthStore().login('a', 'pw')
    openTrip()
    await router.replace('/record?step=2')
    await settle()
    expect(memo().value).toBe('점심')
    await travel(-1)
    expect(url()).toBe('/record')
    expect(page.root.querySelector('.amount')?.textContent).toBe('10,000원')
  })

  it('내용 없이 2단계 주소로 들어오면 첫 단계로 보낸다', async () => {
    await open('/record?step=2')
    expect(url()).toBe('/record')
    expect(page.root.textContent).toContain('얼마를 썼나요?')
  })
})

describe('기록 수정', () => {
  it('금액 수정에서 뒤로 가면 수정 화면으로 돌아오고, 상호는 읽기만 하며 저장 요청에 넣지 않는다', async () => {
    await open('/record?id=e-1')
    expect(page.root.querySelector('.merchant')?.textContent).toContain('가상식당')
    expect(page.root.querySelector('.merchant input')).toBeNull()
    await press('금액 수정')
    expect(url()).toBe('/record?id=e-1&step=1')
    await press('+1만')
    await travel(-1)
    expect(url()).toBe('/record?id=e-1')
    expect(page.root.querySelector('.amount-summary')?.textContent).toContain('15,000원')
    await press('수정 완료')
    expect(requests).toEqual([{ method: 'PATCH', body: { amount: 15000 } }])
    expect(url()).toBe('/')
  })

  it('상호가 null이면 상호 칸을 보여 주지 않는다', async () => {
    useTripStore().current.expenses[0].merchantName = null
    await open('/record?id=e-1')
    expect(page.root.querySelector('.merchant')).toBeNull()
  })
})

describe('여행 만들기의 단계와 브라우저 뒤로 가기', () => {
  const name = () => page.root.querySelector<HTMLInputElement>('.name-field input')!

  async function toStep3() {
    await open('/trips/new')
    type(name(), '부산 여행')
    await press('다음')
    await press('다음')
  }

  it('뒤로 가기로 한 단계씩 돌아가고, 첫 단계에서 나가려 하면 묻는다', async () => {
    await toStep3()
    expect(url()).toBe('/trips/new?step=3')
    await travel(-1)
    expect(url()).toBe('/trips/new?step=2')
    await travel(-1)
    expect(url()).toBe('/trips/new')
    expect(name().value).toBe('부산 여행')
    await travel(-1)
    expect(asking()).toBe(true)
    expect(url()).toBe('/trips/new')
  })

  it('앞 단계를 지우면 앞으로 가기를 막고 이유를 알린다', async () => {
    await toStep3()
    await travel(-2)
    type(name(), '')
    await travel(1)
    expect(url()).toBe('/trips/new')
    expect(page.root.querySelector('[role="alert"]')?.textContent).toContain('여행 이름을 입력해 주세요.')
  })

  it('만든 뒤 뒤로 가면 입력 화면으로 돌아가지 않는다', async () => {
    await toStep3()
    await press('여행 만들기')
    expect(url()).toBe('/done?type=trip')
    await travel(-1)
    expect(url()).toBe('/')
    expect(requests).toHaveLength(1)
  })
})
