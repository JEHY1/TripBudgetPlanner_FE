import { apiRequestWithMeta, limitRequest } from '@/shared/api/client'
import { sendWithTransportRetry } from '@/shared/api/idempotency'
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

/** 계약 `TransportAdditionItem`. 한 방향의 교통비이며 금액은 인원을 곱한 합계다. */
export interface TransportAdditionItem {
  mode: 'EXPRESS_BUS' | 'INTERCITY_BUS' | 'TRAIN' | 'FLIGHT'
  /** 조회한 기준 운임 그대로면 `STANDARD_FARE`, 직접 넣거나 고쳤으면 `MANUAL` */
  source: 'STANDARD_FARE' | 'MANUAL'
  amount: number
}

const ADDITION_LIMIT_MS = 20_000
const ADDITION_ATTEMPTS = 3

/**
 * 확인한 교통비를 지금의 교통비 예산에 더한다. 결과가 불확실하면 같은 키로 자동 재시도한다.
 * `replayed`면 앞서 더한 요청의 저장된 답이라, 예산은 그 뒤 바뀌었을 수 있다.
 */
export async function addTransportCosts(
  tripId: string,
  tripVersion: number,
  items: TransportAdditionItem[],
  idempotencyKey: string,
): Promise<BudgetResult & { replayed: boolean }> {
  const send = () =>
    limitRequest(ADDITION_LIMIT_MS, (signal) =>
      apiRequestWithMeta<{ budget: BudgetSummaryDto }>(`${budgetPath(tripId)}/transport-additions`, {
        method: 'POST',
        body: { items },
        headers: { 'If-Match': `"${tripVersion}"`, 'Idempotency-Key': idempotencyKey },
        signal,
      }),
    )
  const { data, version, replayed } = await sendWithTransportRetry(send, ADDITION_ATTEMPTS)
  return { summary: data.budget, tripVersion: version, replayed }
}
