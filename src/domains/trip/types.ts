import type { TripApiStatus } from './api'

export interface Trip {
  id: string
  name: string
  regionId: string | null
  /** `regionId`를 `/regions` 목록으로 바꾼 표시용 이름 */
  region: string | null
  startDate: string // YYYY-MM-DD
  endDate: string // YYYY-MM-DD
  /** 현재 전체 예산 (null = 예산 미정) */
  budget: number | null
  /** 여행 시작 시점에 고정되는 최초 예산 (null = 미정) */
  initialBudget: number | null
  status: TripApiStatus
  completedAt: string | null
  version: number
}

export type TripStatus = 'planning' | 'ongoing' | 'completed'

export function isTripCompleted(trip: Pick<Trip, 'status'>): boolean {
  return trip.status === 'COMPLETED'
}
