import { formatMonthDayWithWeekday, seoulISODate } from '@/shared/utils/date'

/** "1.10(일) – 1.13(수)". @param {{ startDate: string, endDate: string }} trip */
export function periodText(trip) {
  const start = formatMonthDayWithWeekday(trip.startDate)
  return trip.startDate === trip.endDate ? start : `${start} – ${formatMonthDayWithWeekday(trip.endDate)}`
}

/** 만료 시각을 서울 날짜로. @param {string} expiresAt */
export function expiryText(expiresAt) {
  return Number.isNaN(Date.parse(expiresAt)) ? '' : `${formatMonthDayWithWeekday(seoulISODate(expiresAt))}까지`
}

/**
 * 초대 링크를 쓸 수 없는 이유. 대기 중이면 null.
 * @param {import('./stores/inviteLinkStore').LinkStatus} status
 * @param {boolean} signedIn 로그인하지 않았으면 내가 참여한 링크인지 아직 모른다
 */
export function closedLinkText(status, signedIn) {
  const again = '초대한 사람에게 새 링크를 보내 달라고 해 주세요.'
  switch (status) {
    case 'PENDING':
      return null
    case 'NO_TOKEN':
      return { title: '초대 링크를 다시 열어 주세요', text: '받은 메시지의 초대 링크를 처음부터 다시 눌러 주세요.' }
    case 'JOINED':
      return { title: '이미 함께하는 여행이에요', text: '이 링크로 참여한 여행을 바로 열 수 있어요.' }
    case 'ACCEPTED':
      return {
        title: '이미 사용한 초대 링크예요',
        text: signedIn
          ? `다른 사람이 썼거나, 내가 참여했다가 나온 여행이에요. 함께하려면 ${again}`
          : `내가 참여한 링크라면 로그인해서 여행을 볼 수 있어요. 아니라면 ${again}`,
      }
    case 'EXPIRED':
      return { title: '초대 기간이 지났어요', text: `초대 링크는 7일 동안만 쓸 수 있어요. ${again}` }
    case 'NOT_FOUND':
      return { title: '초대를 찾을 수 없어요', text: `링크가 잘렸거나 없어진 초대예요. ${again}` }
    default:
      return { title: '취소된 초대예요', text: `초대가 취소됐거나 여행이 삭제됐어요. 함께하려면 ${again}` }
  }
}

/** 받은 초대가 끝난 이유. 대기 중이면 null. @param {import('./api').ReceivedInvitation} invitation */
export function closedInvitationText({ status, trip, inviter }) {
  switch (status) {
    case 'PENDING':
      return null
    case 'ACCEPTED':
      return { title: '이미 참여한 초대예요', text: '함께하는 여행은 내 여행에서 볼 수 있어요. 그 여행에서 나왔다면 다시 초대받아야 해요.' }
    case 'DECLINED':
      return { title: '거절한 초대예요', text: '함께하려면 초대한 사람에게 다시 초대해 달라고 해 주세요.' }
    case 'EXPIRED':
      return { title: '초대 기간이 지났어요', text: '초대는 7일 동안만 쓸 수 있어요. 초대한 사람에게 다시 초대해 달라고 해 주세요.' }
    default:
      if (!trip) return { title: '여행이 삭제됐어요', text: '초대받은 여행이 없어져서 참여할 수 없어요.' }
      if (!inviter?.nickname) return { title: '취소된 초대예요', text: '초대한 사람이 탈퇴해서 이 초대는 쓸 수 없어요.' }
      return { title: '취소된 초대예요', text: `${inviter.nickname} 님이 ‘${trip.name}’ 여행 초대를 취소했어요.` }
  }
}
