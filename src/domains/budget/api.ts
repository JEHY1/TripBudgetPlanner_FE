import { apiRequestWithMeta } from '@/shared/api/client'
import type { CommonCostKey } from '@/domains/expense/types'

/** 계약 `PlaceBudgetRow` */
export interface PlaceBudgetRowDto {
  tripPlaceId: string
  name: string
  /** null = 미정 (배정 합계에서는 0으로 셈) */
  plannedCost: number | null
  initialPlannedCost: number | null
  includedInInitialPlan: boolean
  spent: number
}

/** 계약 `CommonCostRow` */
export interface CommonCostRowDto {
  costType: CommonCostKey
  plannedCost: number | null
  initialPlannedCost: number | null
  spent: number
}

/** 계약 `BudgetSummary`. nullable 필드는 계약 그대로 null을 유지한다. */
export interface BudgetSummaryDto {
  /** 현재 전체 예산. null = 미정 (0과 다르다) */
  budget: number | null
  initialBudget: number | null
  spent: number
  /** `budget - spent`. 예산 미정이면 null, 초과면 음수 */
  remaining: number | null
  /** `spent / budget` (0.8 = 80%). 예산이 null 또는 0이면 null */
  spentRate: number | null
  allocated: number
  /** `budget - allocated`. 예산 미정이면 null, 초과 배정이면 음수 */
  unallocated: number | null
  /** 여행 시작 때 고정된 최초 배정 합계. 고정 전이면 null */
  initialAllocated: number | null
  initialPlanFrozenAt: string | null
  places: PlaceBudgetRowDto[]
  /** 항상 `transport, lodging, etc` 순서의 3행 */
  commonCosts: CommonCostRowDto[]
  /** trip version. 예산 쓰기의 `If-Match` */
  version: number
}

/** 계약 `BudgetUpdate`. 전체 예산과 공통 비용 3개를 한 번에 대입한다. */
export interface BudgetUpdateInput {
  budget: number | null
  commonCosts: Record<CommonCostKey, number | null>
}

export interface BudgetResult {
  summary: BudgetSummaryDto
  /** 응답 `ETag`의 trip version (없으면 null) */
  tripVersion: number | null
}

function budgetPath(tripId: string) {
  return `/trips/${encodeURIComponent(tripId)}/budget`
}

export async function getBudget(tripId: string): Promise<BudgetResult> {
  const { data, version } = await apiRequestWithMeta<BudgetSummaryDto>(budgetPath(tripId))
  return { summary: data, tripVersion: version }
}

/** `If-Match`는 trip version. 409 `TRIP_COMPLETED`, 412 `VERSION_CONFLICT`, 428, 400 `INVALID_BUDGET` 등 */
export async function updateBudget(
  tripId: string,
  tripVersion: number,
  input: BudgetUpdateInput,
): Promise<BudgetResult> {
  const { data, version } = await apiRequestWithMeta<BudgetSummaryDto>(budgetPath(tripId), {
    method: 'PUT',
    body: input,
    headers: { 'If-Match': `"${tripVersion}"` },
  })
  return { summary: data, tripVersion: version }
}
