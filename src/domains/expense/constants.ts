import type { IconName } from '@/shared/components/icon/icons'
import type { CommonCostKey, ExpenseCategory } from './types'

interface CategoryMeta {
  label: string
  icon: IconName
  /** 리포트 차트 색 */
  color: string
}

export const EXPENSE_CATEGORIES: Record<ExpenseCategory, CategoryMeta> = {
  admission: { label: '입장·체험', icon: 'ticket', color: '#13786c' },
  food: { label: '식사', icon: 'food', color: '#3f9d86' },
  cafe: { label: '카페', icon: 'cafe', color: '#7fc1ad' },
  shopping: { label: '쇼핑', icon: 'bag', color: '#c98a3c' },
  transport: { label: '교통', icon: 'bus', color: '#5b7f9e' },
  lodging: { label: '숙박', icon: 'bed', color: '#8a6fb0' },
  etc: { label: '기타', icon: 'more', color: '#a4aca8' },
}

export const CATEGORY_ORDER: ExpenseCategory[] = ['admission', 'food', 'cafe', 'shopping', 'transport', 'lodging', 'etc']

/**
 * 장소 종류에 맞는 소비 유형. 키는 계약 `AttractionType.code`(TourAPI 관광타입: 32 숙박, 38 쇼핑, 39 음식점)다.
 * 관광지·문화시설처럼 무엇을 샀는지 분명하지 않은 종류는 넣지 않는다.
 */
export const PLACE_TYPE_CATEGORY: Readonly<Record<string, ExpenseCategory>> = {
  '32': 'lodging',
  '38': 'shopping',
  '39': 'food',
}

/** 여행 공통 비용 — 장소가 없는 소비의 대상 */
export const COMMON_COSTS: Record<CommonCostKey, { name: string; icon: IconName }> = {
  lodging: { name: '숙박비', icon: 'bed' },
  transport: { name: '교통비', icon: 'bus' },
  etc: { name: '기타', icon: 'more' },
}

export const COMMON_COST_ORDER: CommonCostKey[] = ['transport', 'lodging', 'etc']

/** 예산 배분 막대·범례 색 — 장소는 순서대로 순환, 공통 비용은 고정 색 */
export const PLACE_ALLOC_COLORS = ['#195e55', '#6fb59f', '#e2a85a', '#d98c8c', '#7fc1ad']
export const COMMON_ALLOC_COLORS: Record<CommonCostKey, string> = {
  transport: '#8aa9bd',
  lodging: '#b3a2d6',
  etc: '#e0cf6a',
}
