// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import RecordPage from './RecordPage.vue'
import { installSessionExpiredHandler } from '@/app/sessionExpiry'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { DRAFT_STORAGE_KEY } from '@/domains/auth/stores/draftStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { configureSessionExpiredHandler, setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, type, usePinia } from '@/test/mountPage'

const USER_A = { id: 'user-a', loginId: 'a', nickname: 'A' }
const USER_B = { id: 'user-b', loginId: 'b', nickname: 'B' }
const router = createTestRouter({ record: RecordPage })
const scrolledTo: Element[] = []
let expenseReply: () => Response
let loginUser = USER_A
let page: Awaited<ReturnType<typeof mountPages>>

function openTrip() {
  const trips = useTripStore()
  trips.setOwner(loginUser.id)
  trips.workspaces = [
    {
      trip: {
        id: 't-1',
        name: '경주',
        regionId: null,
        status: 'ONGOING',
        startDate: '2020-01-01',
        endDate: '2020-01-02',
        budget: null,
      },
      places: [
        {
          id: 'p-1',
          attractionId: 'a-1',
          name: '첨성대',
          address: null,
          imageUrl: null,
          plannedCost: null,
          visitedOn: null,
          sortOrder: 0,
        },
      ],
      expenses: [],
      budget: null,
    },
  ] as unknown as typeof trips.workspaces
  trips.currentId = 't-1'
}

beforeEach(async () => {
  usePinia()
  sessionStorage.clear()
  scrolledTo.length = 0
  Element.prototype.scrollIntoView = function () {
    scrolledTo.push(this)
  }
  loginUser = USER_A
  expenseReply = () => json({ code: 'INTERNAL' }, 500)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/auth/refresh')) return json({ code: 'UNAUTHORIZED' }, 401)
      if (url.endsWith('/auth/login')) {
        return json({ accessToken: 'new', tokenType: 'Bearer', expiresIn: 900, user: loginUser })
      }
      if (url.endsWith('/expenses')) return expenseReply()
      return json({ code: 'RESOURCE_NOT_FOUND' }, 404)
    }),
  )
  useAuthStore().user = USER_A
  setAccessToken('old')
  openTrip()
  installSessionExpiredHandler(router)
  await router.push('/')
  page = await mountPages(router, '/record')
  button(page.root, '+1만').click()
  await settle()
  button(page.root, '다음').click()
  await settle()
})

afterEach(() => {
  page.unmount()
  setAccessToken(null)
  configureSessionExpiredHandler(() => undefined)
  vi.unstubAllGlobals()
})

async function save() {
  button(page.root, '기록하기').click()
  await settle()
}
const alert = () => page.root.querySelector('[role="alert"]')
const memo = () => page.root.querySelector<HTMLInputElement>('[data-field="memo"]')!

describe('지출 저장 오류 위치', () => {
  it('오류를 하단 버튼 바로 위에 보여 주고 문제 항목으로 스크롤·포커스를 옮긴다', async () => {
    await save()
    expect(alert()?.textContent).toBe('어디에 썼는지 골라 주세요.')
    expect(alert()?.nextElementSibling).toBe(button(page.root, '기록하기'))
    expect(alert()?.closest('.step2')).toBeNull()

    const target = page.root.querySelector('[data-field="target"]')!
    expect(scrolledTo).toEqual([target])
    expect(target.contains(document.activeElement)).toBe(true)
  })

  it('문제 항목을 고치면 안내가 사라진다', async () => {
    await save()
    button(page.root, '첨성대').click()
    await settle()
    expect(alert()).toBeNull()
  })

  it('서버가 알려 준 필드 오류도 해당 입력칸으로 옮긴다', async () => {
    expenseReply = () => json({ code: 'VALIDATION_ERROR', errors: [{ field: 'memo', code: 'SIZE' }] }, 400)
    button(page.root, '첨성대').click()
    await save()
    expect(alert()?.textContent).toContain('500자')
    expect(document.activeElement).toBe(memo())
  })

  it('장소가 여행에서 빠졌다는 서버 오류는 장소를 비워도 안내가 남는다', async () => {
    expenseReply = () => json({ code: 'INVALID_TRIP_PLACE' }, 400)
    button(page.root, '첨성대').click()
    await save()
    expect(alert()?.textContent).toContain('다시 골라 주세요')
    expect(page.root.querySelector('[data-field="target"]')!.contains(document.activeElement)).toBe(true)
  })
})

describe('세션 만료 뒤 작성 내용', () => {
  async function expireWhileSaving() {
    button(page.root, '첨성대').click()
    type(memo(), '점심 메모')
    expenseReply = () => json({ code: 'UNAUTHORIZED' }, 401)
    await save()
  }

  it('이유와 함께 로그인 화면으로 보내고, 같은 사용자가 돌아오면 한 번만 복원한다', async () => {
    await expireWhileSaving()
    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query).toEqual({ redirect: '/record?step=2', session: 'expired' })
    expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).toContain('점심 메모')

    await useAuthStore().login('a', 'pw')
    openTrip()
    await router.replace('/record?step=2')
    await settle()
    expect(page.root.querySelector('.amount-summary')?.textContent).toContain('10,000원')
    expect(page.root.querySelector('.option.selected')?.textContent).toContain('첨성대')
    expect(memo().value).toBe('점심 메모')
    expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()
  })

  it('다른 사용자로 로그인하면 복원하지 않고 지운다', async () => {
    await expireWhileSaving()
    expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).not.toBeNull()
    loginUser = USER_B
    await useAuthStore().login('b', 'pw')
    expect(sessionStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()

    openTrip()
    await router.replace('/record')
    await settle()
    expect(page.root.textContent).toContain('얼마를 썼나요?')
    expect(page.root.textContent).not.toContain('10,000원')
  })
})
