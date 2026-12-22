const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const

/** "YYYY-MM-DD" → 로컬 Date (시간 00:00) */
export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Date → "YYYY-MM-DD" */
export function toISODate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function todayISO(): string {
  return toISODate(new Date())
}

export function todaySeoulISO(): string {
  return seoulISODate(new Date())
}

/** UTC 시각(Date 또는 ISO-8601 문자열)의 Asia/Seoul 날짜 "YYYY-MM-DD" */
export function seoulISODate(instant: Date | string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(typeof instant === 'string' ? new Date(instant) : instant)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}`
}

/** "YYYY-MM-DD"에서 `days`일 뒤 (음수면 앞) */
export function addDays(iso: string, days: number): string {
  const date = parseISODate(iso)
  date.setDate(date.getDate() + days)
  return toISODate(date)
}

/** 두 날짜 사이 일수 차 (b - a) */
export function diffDays(a: string, b: string): number {
  const ms = parseISODate(b).getTime() - parseISODate(a).getTime()
  return Math.round(ms / 86_400_000)
}

/** "2026-11-24" → "11.24(화)" */
export function formatMonthDayWithWeekday(iso: string): string {
  const date = parseISODate(iso)
  return `${date.getMonth() + 1}.${date.getDate()}(${WEEKDAYS[date.getDay()]})`
}

/** "2026-11-24" → "11.24" */
export function formatMonthDay(iso: string): string {
  const date = parseISODate(iso)
  return `${date.getMonth() + 1}.${date.getDate()}`
}

/** "2026-11-24" → "11월 24일 (화)" */
export function formatLongDay(iso: string): string {
  const date = parseISODate(iso)
  return `${date.getMonth() + 1}월 ${date.getDate()}일 (${WEEKDAYS[date.getDay()]})`
}
