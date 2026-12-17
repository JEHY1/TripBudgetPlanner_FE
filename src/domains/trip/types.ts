import type { TripApiStatus } from './api'

export interface Trip {
  id: string
  name: string
  regionId: string | null
  region: string | null
  startDate: string // YYYY-MM-DD
  endDate: string // YYYY-MM-DD
  /** 현재 전체 예산 (null = 예산 미정) */
  budget: number | null
  /** 여행 시작 시점에 고정되는 최초 예산 */
  initialBudget: number | null
  status: TripApiStatus
  completedAt: string | null
  version: number
  completed: boolean
  /** 대표 이미지 경로 (public 기준) */
  heroImage: string | null
}

export type TripStatus = 'planning' | 'ongoing' | 'completed'
