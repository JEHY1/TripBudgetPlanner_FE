// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReceiptPage from './ReceiptPage.vue'
import { installSessionExpiredHandler } from '@/app/sessionExpiry'
import { useAuthStore } from '@/domains/auth/stores/authStore'
import { DRAFT_STORAGE_KEY } from '@/domains/auth/stores/draftStore'
import { useNotificationStore } from '@/domains/notification/stores/notificationStore'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { configureSessionExpiredHandler, setAccessToken } from '@/shared/api/client'
import { button, createTestRouter, json, mountPages, settle, type, usePinia } from '@/test/mountPage'

const USER = { id: 'user-a', loginId: 'a', nickname: 'A' }
const expense = {
  id: 'e-1',
  tripId: 't-1',
  tripPlaceId: null,
  placeName: null,
  merchantName: null,
  receiptId: 'r-1',
  category: 'transport',
  amount: 5000,
  spentOn: '2020-01-01',
  memo: '',
  createdAt: '2020-01-01T00:00:00Z',
  updatedAt: '2020-01-01T00:00:00Z',
  version: 0,
}
const router = createTestRouter({ receipt: ReceiptPage })
let receipt: Record<string, unknown>
let cancelled: string[]
let cancelReply: () => Response
let uploadReply: () => Response
let confirmReply: () => Response
let confirms: Array<{ body: Record<string, unknown>; key: string | null }>
let uploadKeys: (string | null)[]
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
  uploadKeys = []
  confirms = []
  confirmReply = () => json({ code: 'UNAUTHORIZED' }, 401)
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
      if (init?.method === 'POST' && url.endsWith('/receipts')) {
        uploadKeys.push(new Headers(init.headers).get('Idempotency-Key'))
        return uploadReply()
      }
      if (url.endsWith('/confirm')) {
        confirms.push({ body: JSON.parse(String(init?.body)), key: new Headers(init?.headers).get('Idempotency-Key') })
        return confirmReply()
      }
      if (url.endsWith('/attraction-types')) return json([{ id: '3', code: '32', name: '가' }, { id: '1', code: '12', name: '나' }])
      if (url.endsWith('/attractions/a-stay')) return json({ id: 'a-stay', typeId: '3' })
      if (url.endsWith('/attractions/a-sight')) return json({ id: 'a-sight', typeId: '1' })
      if (url.endsWith('/expenses/e-1')) return json(expense)
      if (url.endsWith('/auth/refresh')) return json({ code: 'UNAUTHORIZED' }, 401)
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

  it.each([
    ['확정됨', () => json({ receipt, expense }, 201), 1, '/done'],
    ['응답을 놓친 확정', () => json({ code: 'RECEIPT_ALREADY_CONFIRMED', expenseId: 'e-1' }, 409), 1, '/done'],
    ['실패', () => json({ code: 'VALIDATION_ERROR' }, 400), 0, '/receipt'],
  ] as const)('%s: 확정된 경우에만 안 읽은 알림 수를 나중에 다시 읽는다', async (_name, reply, times, path) => {
    const schedule = vi.spyOn(useNotificationStore(), 'scheduleUnreadRefresh').mockImplementation(() => undefined)
    confirmReply = reply
    page = await mountPages(router, '/receipt?id=r-1')
    button(page.root, '교통비').click()
    await settle()
    button(page.root, '이 내용으로 기록하기').click()
    await settle()
    expect(router.currentRoute.value.path).toBe(path)
    expect(schedule).toHaveBeenCalledTimes(times)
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

describe('읽지 못한 항목', () => {
  const notes = () => [...page.root.querySelectorAll('.missing')].map((el) => el.textContent)
  const alertText = () => page.root.querySelector('[role="alert"]')?.textContent

  async function record() {
    button(page.root, '이 내용으로 기록하기').click()
    await settle()
  }

  it('날짜를 읽지 못했으면 비워 두고 알리며, 고른 뒤에만 저장한다', async () => {
    receipt = { ...receipt, transactionDate: null }
    confirmReply = () => json({ receipt, expense }, 201)
    page = await mountPages(router, '/receipt?id=r-1')
    expect(input('date').value).toBe('')
    expect(notes()).toEqual(['날짜를 읽지 못했어요. 영수증을 보고 골라 주세요.'])
    expect(page.root.querySelector(`#${input('date').getAttribute('aria-describedby')}`)?.textContent).toBe(notes()[0])

    button(page.root, '교통비').click()
    await record()
    expect(confirms).toEqual([])
    expect(alertText()).toBe('영수증의 날짜를 골라 주세요.')
    expect(document.activeElement).toBe(input('date'))

    type(input('date'), '2020-01-02')
    await settle()
    expect(notes()).toEqual([])
    expect(alertText()).toBeUndefined()
    await record()
    expect(confirms[0].body.spentOn).toBe('2020-01-02')
    expect(confirms[0].key).toBeTruthy()
  })

  it('오늘보다 늦게 읽은 날짜도 오늘로 바꿔 채우지 않는다', async () => {
    receipt = { ...receipt, transactionDate: '2999-01-01' }
    page = await mountPages(router, '/receipt?id=r-1')
    expect(input('date').value).toBe('')
    expect(notes()).toEqual(['읽은 날짜(2999-01-01)가 오늘보다 늦어요. 영수증을 보고 골라 주세요.'])
  })

  it('정상으로 읽은 날짜는 여행 기간 밖이어도 그대로 채워 저장한다', async () => {
    receipt = { ...receipt, transactionDate: '2019-12-01' }
    confirmReply = () => json({ receipt, expense }, 201)
    page = await mountPages(router, '/receipt?id=r-1')
    expect(input('date').value).toBe('2019-12-01')
    expect(notes()).toEqual([])
    button(page.root, '교통비').click()
    await record()
    expect(confirms[0].body.spentOn).toBe('2019-12-01')
  })

  it('금액과 상호도 읽지 못했다고 알리고, 상호는 비워도 저장한다', async () => {
    receipt = { ...receipt, totalAmount: null, merchantName: null }
    confirmReply = () => json({ receipt, expense }, 201)
    page = await mountPages(router, '/receipt?id=r-1')
    expect(notes()).toEqual([
      '금액을 읽지 못했어요. 결제한 금액을 입력해 주세요.',
      '상호를 읽지 못했어요. 비워 두어도 기록할 수 있어요.',
    ])
    type(input('amount'), '7000')
    button(page.root, '교통비').click()
    await record()
    expect(confirms[0].body).toMatchObject({ amount: 7000, merchantName: null })
  })

  it('읽은 값을 지웠을 때는 읽지 못했다고 하지 않는다', async () => {
    page = await mountPages(router, '/receipt?id=r-1')
    type(input('amount'), '')
    type(input('date'), '')
    type(input('merchantName'), '')
    await settle()
    expect(notes()).toEqual([])
  })

  it('확인 전에 떠났다 돌아와도 날짜를 다시 고르게 한다', async () => {
    receipt = { ...receipt, transactionDate: null }
    page = await mountPages(router, '/receipt?id=r-1')
    await router.push('/')
    await router.push('/receipt?id=r-1')
    await settle()
    expect(input('date').value).toBe('')
    expect(notes()).toHaveLength(1)
  })
})

describe('영수증의 소비 유형 기본값', () => {
  const category = () => page.root.querySelector('.cats .selected')?.textContent?.trim()
  async function choose(text: string, root: ParentNode = page.root) {
    button(root, text).click()
    await settle()
  }

  beforeEach(async () => {
    const place = { performanceId: null, address: null, imageUrl: null, plannedCost: null, visitedOn: null }
    useTripStore().current.places = [
      { ...place, id: 'p-1', attractionId: 'a-stay', name: '호텔', sortOrder: 0 },
      { ...place, id: 'p-2', attractionId: 'a-sight', name: '유적지', sortOrder: 1 },
      { ...place, id: 'p-3', attractionId: null, performanceId: 'a-stay', name: '햄릿', sortOrder: 2 },
    ]
    page = await mountPages(router, '/receipt?id=r-1')
  })

  it('숙소는 숙박으로 맞추고, 분명하지 않은 종류는 기존 기본값인 식사로 둔다', async () => {
    expect(category()).toBe('식사')
    await choose('호텔')
    expect(category()).toBe('숙박')
    await choose('유적지')
    expect(category()).toBe('식사')
  })

  it('공연은 입장료로 맞추고 출처를 표시한다. 번호가 같은 관광지의 종류를 쓰지 않는다', async () => {
    await choose('햄릿')
    expect(category()).toBe('입장·체험')
    expect(page.root.textContent).toContain('공연정보 출처: 한국문화정보원(한눈에보는문화정보)')
    await choose('유적지')
    expect(category()).toBe('식사')
  })

  it('직접 고른 유형은 장소를 바꾸거나 세션 만료 뒤 되살려도 그대로다', async () => {
    const { places } = useTripStore().current
    await choose('쇼핑', page.root.querySelector('.cats')!)
    await choose('호텔')
    expect(category()).toBe('쇼핑')
    await choose('이 내용으로 기록하기')
    expect(router.currentRoute.value.query.session).toBe('expired')

    await useAuthStore().login('a', 'pw')
    openTrip()
    useTripStore().current.places = places
    await router.replace('/receipt?id=r-1')
    await settle()
    expect(category()).toBe('쇼핑')
    await choose('유적지')
    expect(category()).toBe('쇼핑')
  })
})

describe('영수증 업로드 거절', () => {
  const RESOLUTION_MESSAGE = '사진 해상도가 너무 커요. 4,000만 화소 이하로 줄이거나 다른 사진을 골라 주세요.'
  const photo = new File(['photo'], 'receipt.jpg', { type: 'image/jpeg', lastModified: 1 })

  async function upload(file: File) {
    const picker = page.root.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(picker, 'files', { value: [file], configurable: true })
    picker.dispatchEvent(new Event('change'))
    await settle()
  }
  const alertText = () => page.root.querySelector('[role="alert"]')?.textContent

  it('해상도 초과는 이유를 알려 주고, 자동으로 다시 보내거나 재시도를 권하지 않는다', async () => {
    uploadReply = () => json({ code: 'IMAGE_DIMENSIONS_TOO_LARGE' }, 413)
    page = await mountPages(router, '/receipt')
    await upload(photo)
    // 재시도를 기다리는 중이면 안내가 아직 나오지 않는다.
    expect(alertText()).toBe(RESOLUTION_MESSAGE)
    expect(uploadKeys).toHaveLength(1)
    const uploadButtons = [...page.root.querySelectorAll('button')].filter((el) => !el.closest('.unsettled'))
    expect(uploadButtons.some((el) => el.textContent?.includes('다시'))).toBe(false)
  })

  it('같은 413이어도 용량 초과는 용량 안내를 보여 준다', async () => {
    uploadReply = () => json({ code: 'FILE_TOO_LARGE' }, 413)
    page = await mountPages(router, '/receipt')
    await upload(photo)
    expect(alertText()).toBe('10MB 이하 이미지로 다시 골라 주세요.')
  })

  it('해상도 초과로 거절된 뒤의 업로드는 같은 사진이어도 새 멱등 키를 쓴다', async () => {
    uploadReply = () => json({ code: 'IMAGE_DIMENSIONS_TOO_LARGE' }, 413)
    page = await mountPages(router, '/receipt')
    await upload(photo)
    await upload(photo)
    expect(uploadKeys).toHaveLength(2)
    expect(uploadKeys[0]).toBeTruthy()
    expect(uploadKeys[1]).toBeTruthy()
    expect(uploadKeys[1]).not.toBe(uploadKeys[0])
  })
})
