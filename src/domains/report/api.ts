import { apiRequest } from '@/shared/api/client'
import type { CommonCostKey, ExpenseCategory } from '@/domains/expense/types'

/** 계약 `CategoryTotal` */
export interface CategoryTotalDto {
  category: ExpenseCategory
  amount: number
  count: number
}

/** 계약 `ReportSummary.byPlace[]`. `tripPlaceId`가 null이면 `commonCostType` 행이다. */
export interface ReportPlaceRowDto {
  tripPlaceId: string | null
  commonCostType: CommonCostKey | null
  /** 빠진 장소도 스냅샷 이름으로 온다. */
  name: string
  amount: number
  count: number
}

/** 계약 `ReportSummary.byDay[]`. 여행 기간 각 날짜(0원 포함) + 기간 밖 합계 1행(`date: null`) */
export interface ReportDayRowDto {
  date: string | null
  outsideTrip: boolean
  amount: number
  count: number
}

/** 계약 `ReportSummary`. nullable 필드는 계약 그대로 null을 유지한다(미정을 0으로 바꾸지 않음). */
export interface ReportSummaryDto {
  asOf: string
  currency: 'KRW'
  initialBudget: number | null
  currentBudget: number | null
  spentTotal: number
  /** `currentBudget - spentTotal`. 예산 미정이면 null */
  remaining: number | null
  /** 0.8 = 80%. 예산이 null 또는 0이면 null */
  spentRate: number | null
  /** `spentTotal - initialBudget`. 양수면 최초 예산 초과, 최초 예산 미정이면 null */
  initialBudgetDiff: number | null
  today: { date: string; amount: number; count: number; byCategory: CategoryTotalDto[] }
  byCategory: CategoryTotalDto[]
  /** 금액 내림차순 */
  byPlace: ReportPlaceRowDto[]
  byDay: ReportDayRowDto[]
  remainingDays: number
  /** 예산 미정이거나 남은 일수가 0이면 null */
  dailyRecommendedAmount: number | null
}

export type ReportKind = 'daily' | 'final'

/** 계약 `Report`. `daily`는 23:00 스냅샷, `final`은 여행 완료 시점 스냅샷(여행당 1건) */
export interface ReportDto {
  id: string
  kind: ReportKind
  reportDate: string
  sourceVersion: number
  numericSnapshot: ReportSummaryDto
  generatedAt: string
}

export interface ReportPageDto {
  items: ReportDto[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}

function reportsPath(tripId: string) {
  return `/trips/${encodeURIComponent(tripId)}/reports`
}

/** 실시간 집계. `asOf`를 생략하면 서버가 Asia/Seoul 오늘로 계산한다. */
export function getReportSummary(tripId: string, asOf?: string): Promise<ReportSummaryDto> {
  const query = asOf ? `?${new URLSearchParams({ asOf }).toString()}` : ''
  return apiRequest<ReportSummaryDto>(`${reportsPath(tripId)}/summary${query}`)
}

/** 해당 날짜의 23:00 스냅샷. 없으면 404 `RESOURCE_NOT_FOUND` */
export function getDailyReport(tripId: string, date: string): Promise<ReportDto> {
  return apiRequest<ReportDto>(`${reportsPath(tripId)}/daily?${new URLSearchParams({ date }).toString()}`)
}

/** 저장된 리포트 이력 (`reportDate DESC, id DESC`) */
export function listReports(
  tripId: string,
  options: { kind?: ReportKind; page?: number; size?: number } = {},
): Promise<ReportPageDto> {
  const params = new URLSearchParams({ page: String(options.page ?? 0), size: String(options.size ?? 20) })
  if (options.kind) params.set('kind', options.kind)
  return apiRequest<ReportPageDto>(`${reportsPath(tripId)}?${params.toString()}`)
}

/**
 * 여행 완료 때 서버가 만든 최종 리포트(`GET /reports?kind=final`, 여행당 최대 1건).
 * 아직 없으면(완료 전이거나 백엔드 반영 전에 완료한 여행) null.
 */
export async function getFinalReport(tripId: string): Promise<ReportDto | null> {
  const page = await listReports(tripId, { kind: 'final', page: 0, size: 1 })
  if (!page || !Array.isArray(page.items)) throw new Error('INVALID_REPORT_RESPONSE')
  return page.items.find((item) => item.kind === 'final') ?? null
}
