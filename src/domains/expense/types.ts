export type ExpenseCategory = 'admission' | 'food' | 'cafe' | 'shopping' | 'transport' | 'lodging' | 'etc'

/** 공통 비용 항목 (장소에 속하지 않는 소비) */
export type CommonCostKey = 'lodging' | 'transport' | 'etc'

/** 계약 `Expense`와 같은 모양 */
export interface Expense {
  id: string
  tripId: string
  /** 소비한 장소 (null = 여행 공통 비용, category로 귀속) */
  tripPlaceId: string | null
  receiptId: string | null
  category: ExpenseCategory
  amount: number
  spentOn: string // YYYY-MM-DD
  /** 메모가 없으면 빈 문자열 */
  memo: string
  createdAt: string // UTC ISO-8601
  updatedAt: string // UTC ISO-8601
  version: number
}
