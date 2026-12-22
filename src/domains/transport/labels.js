import { seoulISODate, formatMonthDayWithWeekday } from '@/shared/utils/date'
import { formatWon } from '@/shared/utils/format'

/**
 * @typedef {'EXPRESS_BUS' | 'INTERCITY_BUS' | 'TRAIN' | 'FLIGHT'} TransportMode
 * @typedef {'outbound' | 'inbound'} Leg
 */

/** 화면에 늘어놓는 순서. 서버의 `TransportMode` 순서와 같다. */
export const TRANSPORT_MODES = /** @type {TransportMode[]} */ (['EXPRESS_BUS', 'INTERCITY_BUS', 'TRAIN', 'FLIGHT'])

/** @type {Record<TransportMode, string>} */
export const MODE_NAMES = {
  EXPRESS_BUS: '고속버스',
  INTERCITY_BUS: '시외버스',
  TRAIN: '기차',
  FLIGHT: '국내선',
}

/** @type {Record<Leg, string>} */
export const LEG_NAMES = { outbound: '가는 편', inbound: '오는 편' }

export const FARE_SOURCE_TEXT = '교통정보 출처: 국토교통부(TAGO)'

/**
 * 받은 시각을 서울 시각으로 쓴다. "12.20(일) 14:03"
 * @param {string} instant UTC ISO-8601
 */
export function formatFetchedAt(instant) {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(instant))
  return `${formatMonthDayWithWeekday(seoulISODate(instant))} ${time}`
}

/** @param {string} basisDate 실제로 조회한 날 */
export const referenceText = (basisDate) => `참고 · ${formatMonthDayWithWeekday(basisDate)} 기준`

/** @param {string} fetchedAt */
export const savedText = (fetchedAt) => `${formatFetchedAt(fetchedAt)}에 저장한 값`

/**
 * 하루의 출발 시각 요약. 참고 운임은 시각이 없어 빈 글이다. 시각은 서버가 서울 기준(+09:00)으로 준다.
 * @param {{ departAt: string }[]} departures 출발 순서
 */
export function departuresText(departures) {
  if (!departures.length) return ''
  const first = departures[0].departAt.slice(11, 16)
  const last = departures[departures.length - 1].departAt.slice(11, 16)
  return departures.length === 1 ? `${first} 출발` : `${first}~${last} 출발 · ${departures.length}편`
}

/**
 * 배정하지 않은 예산과 견준 안내. 넘지 않으면 빈 글이다.
 * @param {import('./fares').BudgetFit} fit
 */
export function budgetFitText(fit) {
  switch (fit.kind) {
    case 'undecided':
      return '예산을 정하면 비교해 드려요.'
    case 'already-over':
      return '이미 예산보다 많이 배정했어요.'
    case 'over':
      return `배정하지 않은 예산보다 ${formatWon(fit.amount)} 많아요.`
    default:
      return ''
  }
}
