export type ExpenseCategory = 'admission' | 'food' | 'cafe' | 'shopping' | 'transport' | 'lodging' | 'etc'

/** 공통 비용 항목 (장소에 속하지 않는 소비) */
export type CommonCostKey = 'lodging' | 'transport' | 'etc'

export interface Expense {
  id: string
  amount: number
  category: ExpenseCategory
  /** 소비한 장소 (null = 여행 공통 비용) */
  attractionId: string | null
  date: string // YYYY-MM-DD
  memo: string
  createdAt: number
}
