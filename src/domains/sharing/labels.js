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
