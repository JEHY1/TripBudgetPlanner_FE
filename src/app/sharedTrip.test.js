// @vitest-environment jsdom
/** 여러 사람이 함께 쓰는 여행: 역할별 화면, 사라진 여행, 다시 돌아왔을 때 새로 읽기 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken } from '@/shared/api/client'
import { button, settle, type } from '@/test/mountPage'
import { problem } from '@/test/chatApi'
import { callsOf, expenseOf, legacyTrip, loadApp, memberTrip, MINE, openApp, OWNER, ownerTrip, server, setUpServer, userActor } from '@/test/sharingApi'
import { useTripStore } from '@/domains/trip/stores/tripStore'
import { useToast } from '@/shared/composables/useToast'

let app
beforeAll(loadApp, 60_000)
beforeEach(() => {
  setUpServer()
  Element.prototype.scrollIntoView = () => undefined
  Element.prototype.scrollTo = () => undefined
  useToast().message.value = null
})
afterEach(async () => {
  await app?.close()
  app = undefined
  setAccessToken(null)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const path = () => app.router.currentRoute.value.fullPath
const toast = () => useToast().message.value
async function press(label) {
  button(app.root, label).click()
  await settle()
}

describe('멤버에게 만든 사람 전용 버튼을 숨긴다', () => {
  it('홈에는 결산하기 대신 리포트로 가는 길과 이유를 보여 준다', async () => {
    app = await openApp('/')
    expect(app.has('결산하기')).toBe(false)
    expect(app.text()).toContain('결산은 여행을 만든 사람이 할 수 있어요.')
    expect(app.text()).toContain('함께하는 사람 3명')
    expect(app.text()).toContain('지수 님이 만든 여행이에요')
  })

  it('여행 전환 시트는 내 여행에만 편집과 삭제를 둔다', async () => {
    app = await openApp('/?sheet=trips')
    const labels = [...app.root.querySelectorAll('.trips button[aria-label]')].map((item) => item.getAttribute('aria-label'))
    expect(labels).toEqual(['여행 12 편집', '여행 12 삭제'])
    expect(app.text()).toContain('지수 님의 여행')
  })

  it('리포트의 결산은 주소로 바로 들어와도 열리지 않는다', async () => {
    app = await openApp('/report?complete=1')
    expect(app.root.querySelector('[role="dialog"]')).toBeNull()
    expect(app.has('결산하기')).toBe(false)
    expect(path()).toBe('/report')
  })

  it('완료한 여행의 재개는 예산과 리포트 어디에도 없다', async () => {
    server.trips = [memberTrip('11', { status: 'COMPLETED', completedAt: '2020-01-02T00:00:00Z' })]
    app = await openApp('/budget')
    expect(app.has('다시 시작')).toBe(false)
    expect(app.text()).toContain('만든 사람이 여행을 다시 시작하면 바꿀 수 있어요.')
    await app.router.push('/report')
    await settle()
    expect(app.has('여행 다시 시작하기')).toBe(false)
    expect(app.text()).toContain('여행을 다시 시작하는 것은 만든 사람만 할 수 있어요.')
  })

  it('여행 정보 수정과 결산 완료 주소로 바로 들어오면 돌려보낸다', async () => {
    app = await openApp('/trips/11/edit')
    expect(path()).toBe('/')
    expect(toast()).toBe('만든 사람만 할 수 있어요.')
    await app.router.push('/done?type=complete')
    expect(path()).toBe('/report')
  })

  it('만든 사람에게는 그대로 있다', async () => {
    server.trips = [ownerTrip('12', { memberCount: 2 })]
    app = await openApp('/')
    expect(app.has('결산하기')).toBe(true)
    await app.router.push('/report?complete=1')
    await settle()
    expect(app.root.querySelector('[role="dialog"]').textContent).toContain('여행을 결산할까요?')
  })
})

describe('공유 필드가 없는 이전 서버', () => {
  it('만든 사람으로 보고 멤버 화면과 기록한 사람을 보여 주지 않는다', async () => {
    server.trips = [legacyTrip('12')]
    server.expenses['12'] = [expenseOf('e1', { tripId: '12' })]
    app = await openApp('/')
    expect(app.has('결산하기')).toBe(true)
    expect(app.text()).not.toContain('함께하는 사람')
    expect(app.text()).not.toContain('기록 ·')
    expect(app.root.querySelector('.recent .meta').textContent).toBe('1.1 · 식사')
    await app.router.push('/trips/12/members')
    expect(path()).toBe('/')
    expect(callsOf('GET /trips/12/members')).toHaveLength(0)
  })
})

describe('기록한 사람', () => {
  const minsu = (userId, loginIdMasked) => userActor({ userId, nickname: '민수', loginIdMasked })
  const metas = () => [...app.root.querySelectorAll('.group .meta')].map((item) => item.textContent)

  it('함께 쓰는 여행의 내역에 이름을 쓰고, 같은 닉네임은 가려진 아이디로 구분한다', async () => {
    server.expenses['11'] = [
      expenseOf('e6', { recordedBy: userActor(MINE) }),
      expenseOf('e5', { recordedBy: userActor(OWNER) }),
      expenseOf('e4', { recordedBy: minsu('8', 'mi***') }),
      expenseOf('e3', { recordedBy: minsu('9', 'ms***') }),
      expenseOf('e2', { recordedBy: { state: 'WITHDRAWN', userId: null, nickname: null, loginIdMasked: null } }),
      expenseOf('e1', { recordedBy: { state: 'UNKNOWN', userId: null, nickname: null, loginIdMasked: null } }),
    ]
    app = await openApp('/history')
    expect(metas()).toEqual([
      '식사 · 내가 기록',
      '식사 · 지수 님이 기록',
      '식사 · 민수(mi***) 님이 기록',
      '식사 · 민수(ms***) 님이 기록',
      '식사 · 탈퇴한 사용자가 기록',
      '식사',
    ])
  })

  it('혼자 쓰는 여행에서는 숨기되, 다른 사람이 남긴 지출이 있으면 보여 준다', async () => {
    server.trips = [ownerTrip('12')]
    server.expenses['12'] = [expenseOf('e1', { tripId: '12', recordedBy: userActor(MINE) })]
    app = await openApp('/history')
    expect(metas()).toEqual(['식사'])
    useTripStore().applyExpense(expenseOf('e2', { tripId: '12', recordedBy: userActor(OWNER) }))
    await settle()
    expect(metas()).toEqual(['식사 · 지수 님이 기록', '식사 · 내가 기록'])
  })
})

describe('권한이 바뀌었거나 여행이 사라졌을 때', () => {
  it('403이면 만든 사람만 할 수 있다고 알리고 여행을 다시 읽는다', async () => {
    server.trips = [ownerTrip('11', { status: 'COMPLETED', memberCount: 2 })]
    app = await openApp('/report')
    server.trips = [memberTrip('11', { status: 'COMPLETED' })]
    server.routes['POST /trips/11/reopen'] = () => problem(403, 'TRIP_PERMISSION_DENIED')
    await press('여행 다시 시작하기')
    expect(app.text()).toContain('만든 사람만 할 수 있어요.')
    expect(app.has('여행 다시 시작하기')).toBe(false)
  })

  it('작성 중인 여행에서 내보내지면 알리고 옮기며, 쓰던 내용을 다음 여행에 저장하지 않는다', async () => {
    app = await openApp('/')
    await app.router.push('/record')
    await settle()
    await press('+1만')
    await press('다음')
    await press('교통')
    server.trips = [ownerTrip('12')]
    await press('기록하기')
    await settle()
    expect(path()).toBe('/')
    expect(toast()).toContain('‘여행 11’ 여행을 더는 볼 수 없어요.')
    expect(useTripStore().currentId).toBe('12')
    expect(callsOf('POST /trips/11/expenses')).toHaveLength(1)
    expect(callsOf('POST /trips/12/expenses')).toHaveLength(0)
    expect(useTripStore().lostTrip).toBeNull()
    expect(app.root.querySelector('.screen').hasAttribute('inert')).toBe(false)
  })

  it('남은 여행이 없으면 빈 홈으로 옮기고, 이유를 5초 동안 알린다', async () => {
    server.trips = [memberTrip('11')]
    app = await openApp('/history')
    server.trips = []
    const timer = vi.spyOn(globalThis, 'setTimeout')
    await useTripStore().refreshTripList()
    await settle()
    expect(path()).toBe('/')
    expect(app.text()).toContain('아직 여행이 없어요')
    expect(toast()).toContain('‘여행 11’ 여행을 더는 볼 수 없어요.')
    expect(timer.mock.calls.map(([, delay]) => delay)).toContain(5000)
    timer.mockRestore()
  })

  it('고르려던 여행이 없어졌으면 보던 여행은 그대로 둔다', async () => {
    app = await openApp('/')
    server.trips = [memberTrip('11')]
    await expect(useTripStore().selectTrip('12')).rejects.toMatchObject({ status: 404 })
    expect(useTripStore().currentId).toBe('11')
    expect(useTripStore().loadError).toBeNull()
    expect(useTripStore().trips.map((trip) => trip.id)).toEqual(['11'])
  })
})

describe('화면에 다시 돌아왔을 때', () => {
  async function comeBack(afterMs) {
    vi.setSystemTime(Date.now() + afterMs)
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
  }
  beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }))

  it('30초가 지났을 때만 여행, 지출, 예산을 다시 읽는다', async () => {
    app = await openApp('/')
    const reads = () => ['GET /trips', 'GET /trips/11', 'GET /trips/11/expenses', 'GET /trips/11/budget'].map((call) => callsOf(call).length)
    const before = reads()
    await comeBack(10_000)
    expect(reads()).toEqual(before)
    server.trips = [memberTrip('11', { name: '바뀐 이름', version: 9 }), ownerTrip('12')]
    server.expenses['11'] = [expenseOf('e1', { recordedBy: userActor(OWNER) })]
    await comeBack(25_000)
    expect(reads()).toEqual(before.map((count) => count + 1))
    expect(app.text()).toContain('바뀐 이름')
    expect(app.text()).toContain('지수 님이 기록')
    await comeBack(1_000)
    expect(reads()).toEqual(before.map((count) => count + 1))
  })

  it('실패해도 오류를 보여 주지 않고 보던 내용을 둔다', async () => {
    server.expenses['11'] = [expenseOf('e1')]
    app = await openApp('/')
    const before = app.text()
    for (const rest of ['', '/budget', '/expenses', '/places']) server.routes[`GET /trips/11${rest}`] = () => problem(500, 'INTERNAL')
    await comeBack(31_000)
    expect(app.text()).toBe(before)
  })

  it('고치던 내용을 지우지 않고, 다른 사람이 바꾼 기록은 덮어쓰기 전에 알린다', async () => {
    server.expenses['11'] = [expenseOf('e1', { memo: '점심' })]
    app = await openApp('/')
    await app.router.push('/record?id=e1')
    await settle()
    const memo = () => app.root.querySelector('[data-field="memo"]')
    type(memo(), '내가 고친 메모')
    server.expenses['11'] = [expenseOf('e1', { memo: '점심', amount: 99000, version: 2 })]
    await comeBack(31_000)
    expect(memo().value).toBe('내가 고친 메모')
    server.routes['PATCH /trips/11/expenses/e1'] = ({ body }) =>
      new Response(JSON.stringify(expenseOf('e1', { amount: 99000, version: 3, ...body })), { status: 200 })
    await press('수정 완료')
    expect(callsOf('PATCH /trips/11/expenses/e1')).toHaveLength(0)
    expect(app.text()).toContain('다른 곳에서 이 기록이 바뀌었어요.')
    await press('수정 완료')
    expect(callsOf('PATCH /trips/11/expenses/e1')[0].version).toBe('"2"')
  })

  it('읽는 사이 저장한 내용을 옛 답으로 되돌리지 않는다', async () => {
    app = await openApp('/')
    let answer
    server.routes['GET /trips/11/expenses'] = () => new Promise((resolve) => (answer = resolve))
    await comeBack(31_000)
    useTripStore().applyExpense(expenseOf('new'))
    answer(new Response(JSON.stringify({ items: [], totalPages: 1 })))
    await settle()
    expect(useTripStore().current.expenses.map((item) => item.id)).toEqual(['new'])
  })

  it('그 사이 내보내졌으면 알리고 다른 여행으로 옮긴다', async () => {
    app = await openApp('/budget')
    server.trips = [ownerTrip('12')]
    await comeBack(31_000)
    expect(path()).toBe('/')
    expect(toast()).toContain('더는 볼 수 없어요')
  })

  it('열어 둔 예산 시트는 연 때의 버전으로 저장해 412를 받는다', async () => {
    app = await openApp('/budget')
    app.root.querySelector('.total').click()
    await settle()
    server.trips = [memberTrip('11', { budget: 200000, version: 4 }), ownerTrip('12')]
    await comeBack(31_000)
    server.routes['PUT /trips/11/budget'] = () => problem(412, 'VERSION_CONFLICT')
    await press('저장')
    expect(callsOf('PUT /trips/11/budget')[0].version).toBe('"3"')
    expect(toast()).toContain('다른 곳에서 여행이 바뀌었어요.')
  })
})

describe('멤버 화면', () => {
  const member = (person, role, me = false) => ({ ...person, role, me, joinedAt: '2026-12-01T00:00:00Z' })
  const noContent = () => new Response(null, { status: 204 })
  beforeEach(() => {
    server.members['11'] = [member(OWNER, 'OWNER'), member(MINE, 'EDITOR', true), member({ userId: '9', nickname: '민호', loginIdMasked: 'mh***' }, 'EDITOR')]
  })

  it('멤버는 목록을 보고, 확인을 받은 뒤 나간다', async () => {
    app = await openApp('/trips/11/members')
    expect(app.root.querySelectorAll('.members li')).toHaveLength(3)
    expect(app.text()).toContain('영수증 사진도 함께하는 사람 모두에게 보여요.')
    expect(app.has('내보내기')).toBe(false)
    server.routes['DELETE /trips/11/members/me'] = () => {
      server.trips = [ownerTrip('12')]
      return noContent()
    }
    await press('여행에서 나가기')
    expect(callsOf('DELETE /trips/11/members/me')).toHaveLength(0)
    const dialog = app.root.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('챗봇 대화')
    const leave = [...dialog.querySelectorAll('button')].find((item) => item.textContent === '나가기')
    leave.click()
    leave.click()
    await settle()
    expect(callsOf('DELETE /trips/11/members/me')).toHaveLength(1)
    expect(path()).toBe('/')
    expect(toast()).toBe('‘여행 11’ 여행에서 나왔어요.')
    expect(useTripStore().trips.map((trip) => trip.id)).toEqual(['12'])
  })

  it('마지막 여행에서 나가면 빈 홈에서 나왔다고 알린다', async () => {
    server.trips = [memberTrip('11')]
    app = await openApp('/trips/11/members')
    server.routes['DELETE /trips/11/members/me'] = () => {
      server.trips = []
      return noContent()
    }
    await press('여행에서 나가기')
    ;[...app.root.querySelectorAll('[role="dialog"] button')].find((item) => item.textContent === '나가기').click()
    await settle()
    expect(path()).toBe('/')
    expect(app.text()).toContain('아직 여행이 없어요')
    expect(toast()).toBe('‘여행 11’ 여행에서 나왔어요.')
  })

  it('만든 사람은 멤버를 내보내고, 이미 나간 사람이면 목록만 맞춘다', async () => {
    server.trips = [ownerTrip('11', { memberCount: 3 })]
    server.members['11'] = [member(MINE, 'OWNER', true), member({ userId: '9', nickname: '민수', loginIdMasked: 'ms***' }, 'EDITOR')]
    app = await openApp('/trips/11/members')
    expect(app.has('여행에서 나가기')).toBe(false)
    app.root.querySelector('[aria-label="민수(ms***) 내보내기"]').click()
    await settle()
    server.members['11'] = [member(MINE, 'OWNER', true)]
    const dialog = app.root.querySelector('[role="dialog"]')
    ;[...dialog.querySelectorAll('button')].find((item) => item.textContent === '내보내기').click()
    await settle()
    expect(app.root.querySelectorAll('.members li')).toHaveLength(1)
    expect(useTripStore().trip.memberCount).toBe(1)
    expect(path()).toBe('/trips/11/members')
  })

  it('불러오지 못하면 다시 시도할 수 있고, 나가기 실패는 시트에 알린다', async () => {
    server.routes['GET /trips/11/members'] = () => problem(500, 'INTERNAL')
    app = await openApp('/trips/11/members')
    expect(app.text()).toContain('함께하는 사람을 불러오지 못했어요.')
    delete server.routes['GET /trips/11/members']
    await press('다시 시도')
    expect(app.root.querySelectorAll('.members li')).toHaveLength(3)
    server.routes['DELETE /trips/11/members/me'] = () => problem(409, 'OWNER_CANNOT_LEAVE')
    await press('여행에서 나가기')
    ;[...app.root.querySelectorAll('[role="dialog"] button')].find((item) => item.textContent === '나가기').click()
    await settle()
    expect(app.root.querySelector('[role="dialog"] [role="alert"]').textContent).toContain('만든 사람은 나갈 수 없어요.')
  })
})

describe('영수증 삭제와 취소', () => {
  const receipt = (over) => ({
    id: 'r1', tripId: '11', expenseId: null, status: 'FAILED', uploadedAt: '2020-01-01T00:00:00Z', processedAt: null, confirmedAt: null,
    imageExpiresAt: null, imageDeletedAt: null, merchantName: null, transactionDate: null, currency: null, totalAmount: null, ocrErrorCode: null,
    possibleDuplicate: false, ...over,
  })

  it('canDelete가 false면 취소 버튼 대신 이유를, 없으면 지금처럼 버튼을 보여 준다', async () => {
    server.routes['GET /trips/11/receipts/r1'] = () => new Response(JSON.stringify(receipt({ canDelete: false, uploadedBy: userActor(OWNER) })))
    app = await openApp('/receipt?id=r1')
    expect(app.has('영수증 취소')).toBe(false)
    expect(app.text()).toContain('올린 사람과 여행을 만든 사람만')
    await app.close()
    server.signedIn = true
    server.routes['GET /trips/11/receipts/r1'] = () => new Response(JSON.stringify(receipt({})))
    app = await openApp('/receipt?id=r1')
    expect(app.has('영수증 취소')).toBe(true)
  })

  it('확정한 영수증 사진도 남이 올린 것은 멤버가 지울 수 없다', async () => {
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => undefined
    server.expenses['11'] = [expenseOf('e1', { receiptId: 'r1', recordedBy: userActor(OWNER) })]
    server.routes['GET /trips/11/receipts/r1'] = () => new Response(JSON.stringify(receipt({ status: 'CONFIRMED', canDelete: false })))
    server.routes['GET /trips/11/receipts/r1/image'] = () => new Response('x')
    app = await openApp('/')
    await app.router.push('/record?id=e1')
    await settle()
    expect(app.text()).toContain('기록한 사람지수')
    await press('영수증 보기')
    expect(app.root.querySelector('.receipt-img')).not.toBeNull()
    expect(app.has('이미지만 삭제하기')).toBe(false)
    expect(app.text()).toContain('사진은 올린 사람과 여행을 만든 사람만 삭제할 수 있어요.')
  })
})

describe('여행 전환 시트에서 보던 여행을 지웠을 때', () => {
  async function removeFirst() {
    app.root.querySelector('.trips .delete').click()
    await settle()
    app.root.querySelector('.confirm .danger').click()
    await settle()
    expect(callsOf('DELETE /trips/11')).toHaveLength(1)
  }

  it('남은 여행이 없으면 빈 홈으로 간다', async () => {
    server.trips = [ownerTrip('11')]
    server.routes['DELETE /trips/11'] = () => {
      server.trips = []
      return new Response(null, { status: 204 })
    }
    app = await openApp('/history?sheet=trips')
    await removeFirst()
    expect(path()).toBe('/')
    expect(app.text()).toContain('아직 여행이 없어요')
    expect(app.root.querySelector('[role="dialog"]')).toBeNull()
  })

  it('다른 여행이 남으면 시트를 그대로 둔다', async () => {
    server.trips = [ownerTrip('11'), ownerTrip('12')]
    server.routes['DELETE /trips/11'] = () => new Response(null, { status: 204 })
    app = await openApp('/?sheet=trips')
    await removeFirst()
    expect(app.root.querySelectorAll('.trips .trip')).toHaveLength(1)
    expect(useTripStore().currentId).toBe('12')
  })
})
