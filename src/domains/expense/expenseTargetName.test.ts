import { describe, expect, it } from 'vitest'
import { expenseTargetName } from './composables/useExpenseRows'
import { COMMON_COSTS } from './constants'
import type { Expense } from './types'

const base: Pick<Expense, 'tripPlaceId' | 'placeName' | 'category'> = {
  tripPlaceId: '10',
  placeName: '불국사',
  category: 'admission',
}

describe('expenseTargetName', () => {
  it('장소 소비는 서버 스냅샷 placeName을 쓴다 (여행에서 뺀 장소 포함)', () => {
    expect(expenseTargetName(base)).toBe('불국사')
    // 로컬 장소 목록에 다른 이름이 있어도 스냅샷이 우선이다.
    expect(expenseTargetName(base, [{ id: '10', name: '바뀐 이름' }])).toBe('불국사')
  })

  it('tripPlaceId가 null이면 공통 비용 이름을 쓴다', () => {
    expect(expenseTargetName({ tripPlaceId: null, placeName: null, category: 'lodging' })).toBe(COMMON_COSTS.lodging.name)
    expect(expenseTargetName({ tripPlaceId: null, placeName: null, category: 'transport' })).toBe(COMMON_COSTS.transport.name)
    expect(expenseTargetName({ tripPlaceId: null, placeName: null, category: 'food' })).toBe(COMMON_COSTS.etc.name)
  })

  it('스냅샷이 없는 옛 응답만 로컬 장소 목록으로 보완한다', () => {
    const legacy = { ...base, placeName: null }
    expect(expenseTargetName(legacy, [{ id: '10', name: '첨성대' }])).toBe('첨성대')
    expect(expenseTargetName(legacy)).toBe('여행에서 뺀 장소')
  })
})
