// @vitest-environment jsdom
/** 아이디 초대: 만든 사람의 초대와 취소, 받은 사람의 참여와 거절, 초대 알림과 넘겨받음 알림 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setAccessToken } from '@/shared/api/client'
import { button, json, settle, type } from '@/test/mountPage'
import { problem } from '@/test/chatApi'
import { callsOf, invitationOf, legacyTrip, loadApp, memberTrip, MINE, openApp, ownerTrip, sentOf, server, setUpServer } from '@/test/sharingApi'
import { useToast } from '@/shared/composables/useToast'

let app
beforeAll(loadApp, 60_000)
beforeEach(() => {
  setUpServer()
  Element.prototype.scrollIntoView = () => undefined
  Element.prototype.scrollTo = () => undefined
  useToast().message.value = null
  server.sharing = 'AVAILABLE'
  server.trips = [ownerTrip('12')]
  server.members['12'] = [{ ...MINE, role: 'OWNER', joinedAt: '2020-01-01T00:00:00Z', me: true }]
})
afterEach(async () => {
  await app?.close()
  app = undefined
  setAccessToken(null)
  vi.unstubAllGlobals()
})
const path = () => app.router.currentRoute.value.fullPath
const toast = () => useToast().message.value
const dialog = () => app.root.querySelector('[role="dialog"]')
async function press(label, root = app.root) {
  button(root, label).click()
  await settle()
}
async function enterId(value) {
  await press('아이디로 초대')
  type(app.root.querySelector('#invite-login-id'), value)
  await settle()
  await press('확인', dialog())
}
const lookup = 'POST /trips/12/invitee-lookup'
const send = 'POST /trips/12/invitations'
const invitable = () => json({ loginId: 'seoyeon', nickname: '서연', status: 'INVITABLE' })

describe('초대 입구', () => {
  it('쓸 수 있으면 혼자 쓰는 여행의 홈에서 멤버 화면으로 간다', async () => {
    app = await openApp('/')
    await press('함께하기')
    expect(path()).toBe('/trips/12/members')
    expect(app.has('아이디로 초대')).toBe(true)
  })

  it.each([
    ['API가 없는 이전 서버', () => problem(404, 'RESOURCE_NOT_FOUND')],
    ['꺼진 서버', () => json({ status: 'UNAVAILABLE', maxMembers: 8, invitationValidDays: 7 })],
    ['연결 실패', () => Promise.reject(new TypeError('failed'))],
  ])('%s에서는 숨기고 오류로 보여 주지 않는다', async (_name, reply) => {
    server.trips = [legacyTrip('12')]
    server.routes['GET /trip-sharing'] = reply
    app = await openApp('/')
    expect(app.has('결산하기')).toBe(true)
    expect(app.text()).not.toContain('함께하기')
    expect(app.root.querySelector('[role="alert"]')).toBeNull()
    expect(toast()).toBeNull()
    await app.router.push('/trips/12/members')
    await settle()
    expect(path()).toBe('/')
  })

  it('답이 늦어도 첫 화면을 기다리게 하지 않는다', async () => {
    server.routes['GET /trip-sharing'] = () => new Promise(() => undefined)
    app = await openApp('/')
    expect(app.has('결산하기')).toBe(true)
  })

  it('멤버에게는 초대 버튼이 없고 초대 목록도 묻지 않는다', async () => {
    server.trips = [memberTrip('12')]
    app = await openApp('/trips/12/members')
    expect(app.has('초대')).toBe(false)
    expect(callsOf('GET /trips/12/invitations')).toHaveLength(0)
  })
})

describe('아이디로 초대', () => {
  it('닉네임을 확인한 뒤에만 보내고, 영수증 사진 공유를 알린다', async () => {
    server.routes[lookup] = invitable
    server.routes[send] = () => json(sentOf('71'), 201)
    app = await openApp('/trips/12/members')
    expect(app.text()).toContain('영수증 사진')
    await enterId(' seoyeon ')
    expect(callsOf(lookup)[0].body).toEqual({ loginId: 'seoyeon' })
    expect(callsOf(send)).toHaveLength(0)
    expect(dialog().textContent).toContain('서연 님을 초대할까요?')
    expect(dialog().textContent).toContain('영수증 사진')
    const button1 = button(dialog(), '초대 보내기')
    button1.click()
    button1.click()
    await settle()
    expect(callsOf(send)).toHaveLength(1)
    expect(callsOf(send)[0].key).toBeTruthy()
    expect(toast()).toBe('서연 님에게 초대를 보냈어요.')
    expect(app.root.querySelector('.invitations').textContent).toContain('se***')
  })

  it.each([
    ['SELF', '나는 초대할 수 없어요'],
    ['ALREADY_MEMBER', '서연 님은 이미 함께하고 있어요'],
    ['ALREADY_INVITED', '서연 님에게 이미 초대를 보냈어요'],
  ])('%s이면 이유를 알리고 보내기로 넘어가지 않는다', async (status, text) => {
    server.routes[lookup] = () => json({ loginId: 'seoyeon', nickname: '서연', status })
    app = await openApp('/trips/12/members')
    await enterId('seoyeon')
    expect(dialog().querySelector('[role="alert"]').textContent).toContain(text)
    expect(app.has('초대 보내기')).toBe(false)
  })

  it('없는 아이디와 너무 잦은 확인을 구분해 알린다', async () => {
    server.routes[lookup] = () => problem(404, 'USER_NOT_FOUND')
    app = await openApp('/trips/12/members')
    await enterId('nobody')
    expect(dialog().textContent).toContain('이 아이디로 가입한 사람을 찾지 못했어요')
    server.routes[lookup] = () => json({ code: 'RATE_LIMITED' }, 429, { 'Retry-After': '300' })
    await press('확인', dialog())
    expect(dialog().textContent).toContain('5분 뒤에 다시')
  })

  it('초대가 너무 잦으면 기다릴 시간을 알리고, 그 전에 다시 눌러도 보내지 않는다', async () => {
    server.routes[lookup] = invitable
    server.routes[send] = () => json({ code: 'RATE_LIMITED' }, 429, { 'Retry-After': '300' })
    app = await openApp('/trips/12/members')
    await enterId('seoyeon')
    await press('초대 보내기', dialog())
    expect(dialog().querySelector('[role="alert"]').textContent).toContain('5분 뒤에 다시')
    await press('초대 보내기', dialog())
    expect(callsOf(send)).toHaveLength(1)
    expect(dialog().querySelector('[role="alert"]').textContent).toContain('5분 뒤에 다시')
  })

  it('답을 기다리는 초대까지 8명이면 이유와 함께 막는다', async () => {
    server.sent = Array.from({ length: 7 }, (_, index) => sentOf(String(index + 1)))
    app = await openApp('/trips/12/members')
    expect(button(app.root, '아이디로 초대').disabled).toBe(true)
    expect(app.text()).toContain('답을 기다리는 초대도 인원에 포함돼요')
  })
})

describe('보낸 초대', () => {
  it('확인을 받고 취소한다', async () => {
    server.sent = [sentOf('71')]
    server.routes['DELETE /trips/12/invitations/71'] = () => new Response(null, { status: 204 })
    app = await openApp('/trips/12/members')
    app.root.querySelector('.invitations li button').click()
    await settle()
    expect(callsOf('DELETE /trips/12/invitations/71')).toHaveLength(0)
    await press('초대 취소하기')
    expect(toast()).toBe('초대를 취소했어요.')
    expect(app.text()).toContain('답을 기다리는 초대가 없어요.')
  })

  it('그 사이 답했으면 알리고 목록을 다시 읽는다', async () => {
    server.sent = [sentOf('71')]
    server.routes['DELETE /trips/12/invitations/71'] = () => problem(409, 'INVITATION_NOT_PENDING')
    app = await openApp('/trips/12/members')
    app.root.querySelector('.invitations li button').click()
    await settle()
    server.sent = []
    await press('초대 취소하기')
    expect(dialog().textContent).toContain('이미 답한 초대예요.')
    expect(callsOf('GET /trips/12/invitations')).toHaveLength(2)
  })

  it('함께하기가 꺼져도 남은 초대는 취소할 수 있다', async () => {
    server.sharing = 'UNAVAILABLE'
    server.trips = [ownerTrip('12', { memberCount: 2 })]
    server.sent = [sentOf('71')]
    app = await openApp('/trips/12/members')
    expect(app.has('아이디로 초대')).toBe(false)
    expect(app.root.querySelectorAll('.invitations li')).toHaveLength(1)
  })
})

describe('받은 초대', () => {
  beforeEach(() => {
    server.received = [invitationOf('501')]
  })
  const accept = 'POST /invitations/501/accept'
  const joins = (alreadyMember) => () => {
    server.trips = [ownerTrip('12'), memberTrip('31', { name: '제주' })]
    return json({ tripId: '31', alreadyMember, trip: server.trips[1] })
  }

  it('알림함에서 열어 참여하면 여행을 다시 읽고 그 여행의 홈으로 간다', async () => {
    server.routes[accept] = joins(false)
    app = await openApp('/notifications')
    app.root.querySelector('.received a').click()
    await settle()
    expect(path()).toBe('/invitations/501')
    expect(app.text()).toContain('지수 님이 초대했어요')
    expect(app.text()).toContain('영수증 사진')
    expect(callsOf(accept)).toHaveLength(0)
    await press('참여하기')
    expect(callsOf(accept)).toHaveLength(1)
    expect(callsOf(accept)[0].key).toBeTruthy()
    expect(path()).toBe('/')
    expect(toast()).toBe('‘제주’ 여행에 참여했어요.')
    expect(app.text()).toContain('지수 님이 만든 여행이에요')
  })

  it('이미 함께하는 여행이면 그렇게 알리고 연다', async () => {
    server.routes[accept] = joins(true)
    app = await openApp('/invitations/501')
    await press('참여하기')
    expect(toast()).toBe('이미 함께하는 여행이에요.')
    expect(path()).toBe('/')
  })

  it('여행이 하나도 없는 사람도 새 여행 화면에서 초대를 보고 참여한다', async () => {
    server.trips = []
    server.routes[accept] = () => {
      server.trips = [memberTrip('31', { name: '제주' })]
      return json({ tripId: '31', alreadyMember: false, trip: server.trips[0] })
    }
    app = await openApp('/')
    expect(path()).toBe('/trips/new')
    app.root.querySelector('.received a').click()
    await settle()
    await press('참여하기')
    expect(path()).toBe('/')
    expect(app.text()).toContain('제주')
  })

  it('새 여행 화면을 새로고침해도 받은 초대가 보인다', async () => {
    server.trips = []
    app = await openApp('/trips/new')
    expect(app.root.querySelector('.received').textContent).toContain('지수 님의 초대')
  })

  it('거절은 확인을 받는다', async () => {
    server.routes['POST /invitations/501/decline'] = () => new Response(null, { status: 204 })
    app = await openApp('/notifications')
    await app.router.push('/invitations/501')
    await settle()
    await press('거절')
    expect(callsOf('POST /invitations/501/decline')).toHaveLength(0)
    await press('거절하기')
    expect(callsOf('POST /invitations/501/decline')).toHaveLength(1)
    expect(toast()).toBe('초대를 거절했어요.')
    expect(path()).toBe('/notifications')
  })

  it.each([
    ['ACCEPTED', '이미 참여한 초대예요'],
    ['DECLINED', '거절한 초대예요'],
    ['CANCELLED', '취소된 초대예요'],
    ['EXPIRED', '초대 기간이 지났어요'],
  ])('끝난 초대(%s)는 이유만 보여 준다', async (status, text) => {
    server.received = [invitationOf('501', { status })]
    app = await openApp('/invitations/501')
    expect(app.text()).toContain(text)
    expect(app.has('참여하기')).toBe(false)
  })

  it('삭제된 여행과 탈퇴한 사람의 초대도 자연스럽게 알린다', async () => {
    server.received = [invitationOf('501', { status: 'CANCELLED', trip: null, inviter: { nickname: null } })]
    app = await openApp('/invitations/501')
    expect(app.text()).toContain('여행이 삭제됐어요')
    server.received = [invitationOf('502', { status: 'CANCELLED', inviter: { nickname: null } })]
    await app.router.push('/invitations/502')
    await settle()
    expect(app.text()).toContain('초대한 사람이 탈퇴해서')
    expect(app.text()).not.toContain('null')
  })

  it('초대한 사람의 이름이 없어도 대기 중인 초대에 참여할 수 있다', async () => {
    server.received = [invitationOf('501', { inviter: { nickname: null } })]
    app = await openApp('/notifications')
    expect(app.root.querySelector('.received').textContent).toContain('받은 초대')
    await app.router.push('/invitations/501')
    await settle()
    expect(app.text()).toContain('여행에 초대받았어요')
    expect(app.has('참여하기')).toBe(true)
  })

  it('누르는 사이 취소됐으면 지금 상태로 바꾼다', async () => {
    app = await openApp('/invitations/501')
    server.received = [invitationOf('501', { status: 'CANCELLED' })]
    server.routes[accept] = () => problem(410, 'INVITATION_CANCELLED')
    await press('참여하기')
    expect(app.text()).toContain('취소된 초대예요')
    expect(app.has('참여하기')).toBe(false)
  })

  it('인원이 찼으면 이유를 알리고 초대는 그대로 둔다', async () => {
    server.routes[accept] = () => problem(409, 'TRIP_MEMBER_LIMIT')
    app = await openApp('/invitations/501')
    await press('참여하기')
    expect(app.root.querySelector('[role="alert"]').textContent).toContain('8명까지')
    expect(app.has('참여하기')).toBe(true)
  })

  it('꺼져 있으면 참여는 막고 거절은 할 수 있다', async () => {
    server.sharing = 'UNAVAILABLE'
    app = await openApp('/invitations/501')
    expect(app.text()).toContain('지금은 함께하기를 사용할 수 없어요')
    expect(button(app.root, '참여하기').disabled).toBe(true)
    expect(button(app.root, '거절').disabled).toBe(false)
  })

  it('남의 초대는 찾을 수 없다고 알린다', async () => {
    app = await openApp('/invitations/999')
    expect(app.text()).toContain('초대를 찾을 수 없어요')
  })
})

describe('알림', () => {
  const notification = (type, over = {}) => ({
    id: '801', type, tripId: '31', reportId: null, payload: {}, title: '서버가 쓴 제목', body: '서버가 쓴 내용',
    createdAt: '2026-12-20T00:00:00Z', readAt: '2026-12-20T00:00:00Z', ...over,
  })
  const listed = (item) => {
    server.routes['GET /notifications'] = () => json({ items: [item], nextCursor: null, unreadCount: 0 })
    server.routes['GET /notifications/801'] = () => json(item)
    server.routes['PATCH /notifications/801'] = () => json(item)
  }

  it('초대 알림과 푸시는 초대 화면을 연다', async () => {
    server.received = [invitationOf('501')]
    listed(notification('TRIP_INVITATION', { payload: { invitationId: '501' } }))
    app = await openApp('/notifications')
    app.root.querySelector('.item').click()
    await settle()
    expect(path()).toBe('/invitations/501')
    await app.router.push('/push-open?notificationId=801&type=TRIP_INVITATION&tripId=31')
    await settle()
    expect(path()).toBe('/invitations/501')
  })

  it('푸시에 초대 번호가 있으면 알림을 다시 읽지 않고 바로 연다', async () => {
    server.received = [invitationOf('501')]
    app = await openApp('/push-open?notificationId=801&type=TRIP_INVITATION&tripId=31&invitationId=501')
    expect(path()).toBe('/invitations/501')
    expect(callsOf('GET /notifications/801')).toHaveLength(0)
  })

  it('초대 번호를 읽지 못한 푸시는 알림함을 연다', async () => {
    app = await openApp('/push-open?notificationId=801&type=TRIP_INVITATION&tripId=31')
    expect(path()).toBe('/notifications')
  })

  it('넘겨받음 알림은 역할을 다시 읽고 그 여행의 홈을 연다', async () => {
    server.trips = [ownerTrip('12'), memberTrip('31')]
    listed(notification('TRIP_OWNERSHIP_TRANSFERRED'))
    app = await openApp('/notifications')
    server.trips = [ownerTrip('12'), ownerTrip('31', { memberCount: 2 })]
    app.root.querySelector('.item').click()
    await settle()
    expect(path()).toBe('/')
    expect(toast()).toContain('이제 이 여행을 관리해요')
    expect(app.text()).toContain('여행 31')
    expect(app.has('결산하기')).toBe(true)
  })

  it('모르는 종류는 서버의 제목과 내용을 그대로 보여 준다', async () => {
    listed(notification('SOMETHING_NEW'))
    app = await openApp('/notifications')
    expect(app.root.querySelector('.item').textContent).toContain('서버가 쓴 제목')
    expect(app.root.querySelector('.item').textContent).toContain('서버가 쓴 내용')
  })
})
