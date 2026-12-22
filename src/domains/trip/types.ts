import type { TripApiStatus, TripPersonDto, TripRole } from './api'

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
  /** 이 여행에서 나의 역할. 여행 공유 전의 서버는 주지 않아 만든 사람으로 채운다. */
  myRole?: TripRole
  owner?: TripPersonDto | null
  /** 만든 사람을 포함한 인원 */
  memberCount?: number
}

export type TripStatus = 'planning' | 'ongoing' | 'completed'

export function isTripCompleted(trip: Pick<Trip, 'status'>): boolean {
  return trip.status === 'COMPLETED'
}

/** 여행 정보 변경, 삭제, 결산, 재개, 멤버 관리를 할 수 있는지 */
export function isTripOwner(trip: Pick<Trip, 'myRole'>): boolean {
  return trip.myRole !== 'EDITOR'
}

/** 다른 사람과 함께 쓰는 여행인지 */
export function isTripShared(trip: Pick<Trip, 'memberCount'>): boolean {
  return (trip.memberCount ?? 1) > 1
}

/** 만든 사람 전용 기능을 멤버가 썼을 때의 안내 */
export const OWNER_ONLY_MESSAGE = '만든 사람만 할 수 있어요.'
