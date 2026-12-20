/** @type {Record<string, string>} */
const NOTICE_TEXT = {
  WEATHER_UNAVAILABLE: '날씨 예보를 불러오지 못해 날씨는 빼고 답했어요.',
  WEATHER_OUT_OF_RANGE: '예보가 없는 날짜가 있어요. 출발하기 전에 날씨를 다시 확인해 주세요.',
  EVENT_PERIOD_UNKNOWN: '기간을 알 수 없는 축제가 있어요. 가기 전에 열리는 날짜를 꼭 확인해 주세요.',
  PLACES_REMOVED: '확인할 수 없는 장소는 추천에서 뺐어요.',
}

/**
 * 아는 안내 코드만 쉬운 문구로 바꾼다. 모르는 코드는 무시한다.
 * @param {string[]} codes
 * @returns {string[]}
 */
export function noticeTexts(codes) {
  return Object.entries(NOTICE_TEXT).flatMap(([code, text]) => (codes.includes(code) ? [text] : []))
}

/**
 * "2026-12-24" → "2026.12.24"
 * @param {string} iso
 */
const dateText = (iso) => iso.split('-').map(Number).join('.')

/** @type {Record<string, string>} */
const EVENT_STATUS_TEXT = {
  UPCOMING: '열릴 예정',
  ONGOING: '진행 중',
  ENDED: '끝난 축제',
  UNKNOWN: '기간 확인 필요',
}

/**
 * 축제 카드의 상태와 기간. 축제가 아니면 null.
 * @param {{ eventStatus: string | null, eventStartDate: string | null, eventEndDate: string | null }} card
 * @returns {{ status: string | null, period: string } | null}
 */
export function festivalInfo({ eventStatus, eventStartDate: start, eventEndDate: end }) {
  if (!eventStatus) return null
  let period = '기간을 알 수 없어요'
  if (start && end) period = start === end ? dateText(start) : `${dateText(start)} – ${dateText(end)}`
  else if (start) period = `${dateText(start)}부터`
  else if (end) period = `${dateText(end)}까지`
  return { status: EVENT_STATUS_TEXT[eventStatus] ?? null, period }
}

const TIME_FORMAT = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/**
 * 서버 시각을 한국 시각으로 보여 준다. 읽을 수 없으면 빈 문자열.
 * @param {string | null} iso
 * @returns {string}
 */
export function seoulTimeText(iso) {
  const date = new Date(iso ?? '')
  return Number.isNaN(date.getTime()) ? '' : TIME_FORMAT.format(date)
}
