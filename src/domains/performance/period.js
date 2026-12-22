import { addDays, diffDays, formatMonthDayWithWeekday } from '@/shared/utils/date'

/** 한 번에 찾을 수 있는 날 수(첫날과 마지막 날 포함) */
export const MAX_PERIOD_DAYS = 14
/** 서버가 찾아 주는 가장 먼 날(오늘부터) */
const MAX_DAYS_AHEAD = 365

/** @param {string} today */
export const lastSearchDate = (today) => addDays(today, MAX_DAYS_AHEAD)

/**
 * 처음 찾는 기간. 여행 기간을 쓰되 지난 날은 빼고, 14일이 넘으면 앞의 14일로 시작한다.
 * 끝난 여행은 오늘부터 같은 일수로 바꾼다.
 * @param {{ startDate: string, endDate: string }} trip
 * @param {string} today
 */
export function initialPeriod(trip, today) {
  const past = trip.endDate < today
  const from = past || trip.startDate < today ? today : trip.startDate
  const to = past ? addDays(today, diffDays(trip.startDate, trip.endDate)) : trip.endDate
  const limit = addDays(from, MAX_PERIOD_DAYS - 1)
  return { from, to: to > limit ? limit : to }
}

/**
 * 찾을 수 없는 기간이면 고칠 방법을 알려 준다. 문제가 없으면 빈 글이다.
 * @param {{ from: string, to: string }} period
 * @param {string} today
 */
export function periodError({ from, to }, today) {
  if (!from || !to) return '날짜를 골라 주세요.'
  if (from < today) return '지난 날짜는 찾을 수 없어요. 오늘부터 골라 주세요.'
  if (to < from) return '마지막 날을 첫날 이후로 골라 주세요.'
  if (to > lastSearchDate(today)) return '오늘부터 365일 안의 날짜만 찾을 수 있어요.'
  if (diffDays(from, to) >= MAX_PERIOD_DAYS) {
    const limit = formatMonthDayWithWeekday(addDays(from, MAX_PERIOD_DAYS - 1))
    return `한 번에 ${MAX_PERIOD_DAYS}일까지 찾을 수 있어요. 마지막 날을 ${limit}까지로 골라 주세요.`
  }
  return ''
}
