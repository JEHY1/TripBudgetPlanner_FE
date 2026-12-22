import { formatMonthDay, formatMonthDayWithWeekday } from '@/shared/utils/date'
import { formatWon } from '@/shared/utils/format'

/** 공연 정보의 출처(계약 D46). 공연을 보여 주는 화면에 표시한다. */
export const PERFORMANCE_ATTRIBUTION = '공연정보 출처: 한국문화정보원(한눈에보는문화정보)'

/** 목록이 모든 공연을 담지 않는다는 안내. 찾기 결과에 늘 보여 준다. */
export const COVERAGE_TEXT = '모든 공연이 나오지는 않아요. 등록된 공연만 비용이 적은 순으로 보여 드려요.'

/**
 * @typedef {'FREE' | 'PAID' | 'UNKNOWN' | 'UNCHECKED'} PriceState
 * @typedef {{ priceState: PriceState, sortAmount: number | null }} Price
 */

/**
 * 요금 한 줄. 금액을 모르면 0원이나 무료로 보이지 않게 따로 쓴다.
 * @param {Price} price
 */
export function priceText({ priceState, sortAmount }) {
  if (priceState === 'FREE') return '무료'
  if (priceState === 'PAID' && sortAmount !== null) return `${formatWon(sortAmount)}부터`
  return '요금 확인 필요'
}

/**
 * 여러 명의 합계. 금액을 알 때만 쓴다.
 * @param {Price} price
 * @param {number} people
 */
export const groupPriceText = ({ priceState, sortAmount }, people) =>
  people > 1 && priceState === 'PAID' && sortAmount !== null ? `${people}명 ${formatWon(sortAmount * people)}부터` : ''

/** @param {{ startDate: string, endDate: string }} run 공연하는 기간 */
export const runText = ({ startDate, endDate }) =>
  startDate === endDate
    ? formatMonthDayWithWeekday(startDate)
    : `${formatMonthDayWithWeekday(startDate)} – ${formatMonthDayWithWeekday(endDate)}`

/**
 * 지역은 시군구와 함께 쓴다. 광주와 전남이 한 지역이라 지역 이름만으로는 알기 어렵다.
 * @param {{ venueName: string | null, regionId: string | null, sigunguName: string | null }} performance
 * @param {readonly { id: string, name: string }[]} regions
 */
export function venueText({ venueName, regionId, sigunguName }, regions) {
  const region = regions.find((item) => item.id === regionId)?.name
  return [venueName, [region, sigunguName].filter(Boolean).join(' ')].filter(Boolean).join(' · ')
}

/**
 * 고른 기간에 아직 공연을 다 모으지 못한 날이 있으면 알린다. 없으면 빈 글이다.
 * @param {string | null} collectedThrough 모두 모은 마지막 날
 * @param {string} to
 */
export function collectionText(collectedThrough, to) {
  if (!collectedThrough) return '아직 공연을 모으고 있어요. 나중에 다시 찾아보면 더 나올 수 있어요.'
  if (to <= collectedThrough) return ''
  return `${formatMonthDay(collectedThrough)} 뒤는 아직 다 모으지 못한 날짜예요. 나중에 다시 찾아보면 더 나올 수 있어요.`
}
