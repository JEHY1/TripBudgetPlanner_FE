import type { ActorDto } from '@/domains/trip/api'

export type ExpenseCategory = 'admission' | 'food' | 'cafe' | 'shopping' | 'transport' | 'lodging' | 'etc'

/** 공통 비용 항목 (장소에 속하지 않는 소비) */
export type CommonCostKey = 'lodging' | 'transport' | 'etc'

/** 계약 `Expense`와 같은 모양 */
export interface Expense {
  id: string
  tripId: string
  /** 소비한 장소 (null = 여행 공통 비용, category로 귀속) */
  tripPlaceId: string | null
  /**
   * 연결 장소 이름 스냅샷. 장소가 여행에서 빠져도 남는다. `tripPlaceId`가 null이면 null(공통 비용).
   * 백엔드 V6 이전 응답이나 이 기기에만 남은 옛 소비에는 없을 수 있어 읽을 때 null로 맞춘다.
   */
  placeName: string | null
  /** 영수증에서 확인한 상호(읽기 전용). 영수증 없이 만든 소비와 이 필드가 없는 응답은 null로 맞춘다. */
  merchantName: string | null
  receiptId: string | null
  category: ExpenseCategory
  amount: number
  spentOn: string // YYYY-MM-DD
  /** 메모가 없으면 빈 문자열 */
  memo: string
  createdAt: string // UTC ISO-8601
  updatedAt: string // UTC ISO-8601
  version: number
  /** 기록한 사람. 돈을 낸 사람이 아니다. 여행 공유 전의 서버에는 없다. */
  recordedBy?: ActorDto | null
}
