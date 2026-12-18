// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReceiptPage from './ReceiptPage.vue'
import { installSessionExpiredHandler } from '@/app/sessionExpiry'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { DRAFT_STORAGE_KEY } from '@/domains/auth/stores/draftStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { configureSessionExpiredHandler, setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, type, usePinia } from '@/test/mountPage'

const USER = { id: 'user-a', loginId: 'a', nickname: 'A' }
const router = createTestRouter({ receipt: ReceiptPage })
let receipt: Record<string, unknown>
let cancelled: string[]
let cancelReply: () => Response
let page: Awaited<ReturnType<typeof mountPages>>

function openTrip() {
  const trips = useTripStore()
  trips.setOwner(USER.id)
  trips.workspaces = [
    {
      trip: { id: 't-1', name: '경주', status: 'ONGOING', startDate: '2020-01-01', endDate: '2020-01-02' },
      places: [],
      expenses: [],
      budget: null,
    },
  ] as unknown as typeof trips.workspaces
  trips.currentId = 't-1'
}

beforeEach(async () => {
  usePinia()
  sessionStorage.clear()
  Element.prototype.scrollIntoView = () => undefined
  URL.createObjectURL = () => 'blob:receipt-image'
  URL.revokeObjectURL = () => undefined
  cancelled = []
  cancelReply = () => new Response(null, { status: 204 })
  receipt = {
    id: 'r-1',
    tripId: 't-1',
    status: 'REVIEW_REQUIRED',
    uploadedAt: '2020-01-01T00:00:00Z',
    merchantName: '읽은 상호',
    transactionDate: '2020-01-01',
    currency: 'KRW',
    totalAmount: 5000,
    ocrErrorCode: null,
    possibleDuplicate: false,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        cancelled.push(url)
        return cancelReply()
      }
      if (url.endsWith('/auth/refresh') || url.endsWith('/confirm')) return json({ code: 'UNAUTHORIZED' }, 401)
      if (url.endsWith('/auth/login')) return json({ accessToken: 'new', tokenType: 'Bearer', expiresIn: 900, user: USER })
      if (url.endsWith('/image')) return new Response('image-bytes')
      if (url.endsWith('/receipts/r-1')) return json(receipt)
      return json({ code: 'RESOURCE_NOT_FOUND' }, 404)
    }),
  )
  useAuthStore().user = USER
  setAccessToken('old')
  openTrip()
  installSessionExpiredHandler(router)
  await router.push('/')
})

afterEach(() => {
  page.unmount()
  setAccessToken(null)
  configureSessionExpiredHandler(() => undefined)
  vi.unstubAllGlobals()
})

const input = (field: string) => page.root.querySelector<HTMLInputElement>(`input[data-field="${field}"]`)!

describe('영수증 확인 화면', () => {
  it('저장 오류를 기록 버튼 바로 위에 보여 주고 문제 항목으로 포커스를 옮긴다', async () => {
    page = await mountPages(router, '/receipt?id=r-1')
    type(input('amount'), '')
    button(page.root, '이 내용으로 기록하기').click()
    await settle()
    const alert = page.root.querySelector('[role="alert"]')!
    expect(alert.textContent).toBe('원화 금액을 입력해 주세요.')
    expect(alert.nextElementSibling).toBe(button(page.root, '이 내용으로 기록하기'))
    expect(document.activeElement).toBe(input('amount'))
  })

  it('세션이 만료돼도 고친 값을 복원하고, 이미지는 저장하지 않는다', async () => {
    page = await mountPages(router, '/receipt?id=r-1')
    expect(page.root.querySelector('img')?.getAttribute('src')).toBe('blob:receipt-image')
    type(input('amount'), '12345')
    type(input('merchantName'), '고친 상호')
    button(page.root, '교통비').click()
    await settle()
    button(page.root, '이 내용으로 기록하기').click()
    await settle()
    expect(router.currentRoute.value.query.session).toBe('expired')
    const stored = sessionStorage.getItem(DRAFT_STORAGE_KEY)
    expect(stored).toContain('12345')
    expect(stored).not.toMatch(/blob:|data:|image/i)

    await useAuthStore().login('a', 'pw')
    openTrip()
    await router.replace('/receipt?id=r-1')
    await settle()
    expect(input('amount').value).toBe('12345')
    expect(input('merchantName').value).toBe('고친 상호')
    expect(page.root.querySelector('.option.selected')?.textContent).toContain('교통비')
  })

  it('서버 쪽 OCR 문제면 사진 탓을 하지 않고 직접 기록을 먼저 권한다', async () => {
    receipt = { ...receipt, status: 'FAILED', ocrErrorCode: 'OCR_PROVIDER_AUTH_FAILED' }
    page = await mountPages(router, '/receipt?id=r-1')
    expect(page.root.textContent).toContain('지금은 자동 읽기를 쓸 수 없어요')
    expect(page.root.textContent).not.toContain('흐리거나')
    expect(page.root.querySelector('button.primary')?.textContent).toContain('직접 기록하기')
  })

  it.each(['REVIEW_REQUIRED', 'FAILED'])('영수증 취소는 확인을 받은 뒤에만 실행한다 (%s)', async (status) => {
    receipt = { ...receipt, status }
    page = await mountPages(router, '/receipt?id=r-1')
    button(page.root, '영수증 취소').click()
    await settle()
    expect(page.overlay.textContent).toContain('취소한 영수증은 되돌릴 수 없어요.')
    button(page.overlay, '돌아가기').click()
    await settle()
    expect(cancelled).toEqual([])
    expect(page.overlay.textContent).toBe('')

    button(page.root, '영수증 취소').click()
    await settle()
    button(page.overlay, '영수증 취소하기').click()
    await settle()
    expect(cancelled).toHaveLength(1)
    expect(router.currentRoute.value.name).toBe('home')
  })

  it('취소에 실패하면 화면에 남는다', async () => {
    cancelReply = () => json({ code: 'INTERNAL' }, 500)
    page = await mountPages(router, '/receipt?id=r-1')
    button(page.root, '영수증 취소').click()
    await settle()
    button(page.overlay, '영수증 취소하기').click()
    await settle()
    expect(router.currentRoute.value.name).toBe('receipt')
    expect(input('amount').value).toBe('5000')
  })
})
