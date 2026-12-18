import { seoulISODate, todaySeoulISO } from '@/shared/utils/date'

/** `planned`: 방문일이 아직 오지 않음, `visited`: 기준일이거나 그 전 */
export type VisitState = 'none' | 'planned' | 'visited'

/**
 * 방문 여부를 가르는 기준일(Asia/Seoul). 기기 시간대와 상관없이 서울 날짜를 쓰고,
 * 완료한 여행은 오늘 대신 완료한 날로 고정해 나중에 결과가 바뀌지 않게 한다(계약 D29).
 */
export function visitReferenceDate(trip: { status: string; completedAt: string | null }): string {
  return trip.status === 'COMPLETED' && trip.completedAt ? seoulISODate(trip.completedAt) : todaySeoulISO()
}

/** 방문일로 정하는 방문 상태. 서버에는 날짜만 있으므로 기준일(`YYYY-MM-DD`)과 비교한다. */
export function visitStateOf(visitedOn: string | null, referenceDate: string): VisitState {
  if (!visitedOn) return 'none'
  return visitedOn > referenceDate ? 'planned' : 'visited'
}
