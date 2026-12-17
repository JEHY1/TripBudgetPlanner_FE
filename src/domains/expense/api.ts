import { apiRequest, apiRequestWithMeta } from '@/shared/api/client'
import { sendWithTransportRetry } from '@/shared/api/idempotency'
import type { Expense, ExpenseCategory } from './types'

/** 계약 `ExpenseCreate`. `tripPlaceId`는 생략하지 않고 장소 ID 또는 null을 보낸다. */
export interface ExpenseCreateInput {
  tripPlaceId: string | null
  category: ExpenseCategory
  amount: number
  spentOn: string
  /** 생략/null은 서버에서 빈 문자열로 저장된다. */
  memo: string | null
}

/** 계약 `ExpenseUpdate`. 보낸 필드만 대입한다(최소 1개). */
export type ExpenseUpdateInput = Partial<ExpenseCreateInput>

export interface ExpenseListQuery {
  from?: string
  to?: string
  category?: ExpenseCategory
  keyword?: string
}

interface ExpensePageDto {
  items: Expense[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}

const PAGE_SIZE = 100

function expensesPath(tripId: string) {
  return `/trips/${encodeURIComponent(tripId)}/expenses`
}

function expensePath(tripId: string, expenseId: string) {
  return `${expensesPath(tripId)}/${encodeURIComponent(expenseId)}`
}

function ifMatch(version: number): HeadersInit {
  return { 'If-Match': `"${version}"` }
}

/** 활성 소비 전체 (`spentOn DESC, createdAt DESC, id DESC`). 모든 페이지를 순서대로 받는다. */
export async function listExpenses(tripId: string, query: ExpenseListQuery = {}): Promise<Expense[]> {
  const items: Expense[] = []
  for (let page = 0; ; page++) {
    const params = new URLSearchParams({ page: String(page), size: String(PAGE_SIZE) })
    if (query.from) params.set('from', query.from)
    if (query.to) params.set('to', query.to)
    if (query.category) params.set('category', query.category)
    const keyword = query.keyword?.trim()
    if (keyword) params.set('keyword', keyword)
    const response = await apiRequest<ExpensePageDto>(`${expensesPath(tripId)}?${params.toString()}`)
    if (!response || !Array.isArray(response.items) || !Number.isInteger(response.totalPages)) {
      throw new Error('INVALID_API_RESPONSE')
    }
    items.push(...response.items)
    if (page + 1 >= response.totalPages || response.items.length === 0) return items
  }
}

export async function getExpense(tripId: string, expenseId: string): Promise<Expense> {
  return apiRequest<Expense>(expensePath(tripId, expenseId))
}

/** 소비 생성. Idempotency-Key 필수, 결과가 불확실하면 같은 키로 자동 재시도한다. */
export function createExpense(tripId: string, input: ExpenseCreateInput, idempotencyKey: string): Promise<Expense> {
  return sendWithTransportRetry(() =>
    apiRequest<Expense>(expensesPath(tripId), {
      method: 'POST',
      body: input,
      headers: { 'Idempotency-Key': idempotencyKey },
    }),
  )
}

/** 소비 수정. `If-Match`는 소비 version (trip version이 아님) */
export async function updateExpense(
  tripId: string,
  expenseId: string,
  version: number,
  input: ExpenseUpdateInput,
): Promise<Expense> {
  const { data } = await apiRequestWithMeta<Expense>(expensePath(tripId, expenseId), {
    method: 'PATCH',
    body: input,
    headers: ifMatch(version),
  })
  return data
}

/** 소비 소프트 삭제. `If-Match`는 소비 version, 이미 삭제됐으면 404 */
export function deleteExpense(tripId: string, expenseId: string, version: number): Promise<void> {
  return apiRequest<void>(expensePath(tripId, expenseId), {
    method: 'DELETE',
    headers: ifMatch(version),
  })
}
