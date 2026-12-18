import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { matchesExpenseKeyword, toExpenseRow } from './composables/useExpenseRows'
import type { Expense } from './types'
import { useTripStore } from '@/domains/trip/stores/tripStore'

const common: Expense = {
  id: '1',
  tripId: 't-1',
  tripPlaceId: null,
  placeName: null,
  merchantName: '가상식당 GS',
  receiptId: 'r-1',
  category: 'etc',
  amount: 9000,
  spentOn: '2026-12-18',
  memo: '',
  createdAt: '2026-12-18T03:00:00Z',
  updatedAt: '2026-12-18T03:00:00Z',
  version: 0,
}
const atPlace: Expense = { ...common, tripPlaceId: '10', placeName: '불국사', category: 'food', memo: '점심' }

beforeEach(() => setActivePinia(createPinia()))

describe('영수증 상호 표시', () => {
  it('장소가 없으면 상호를 제목으로 쓴다', () => {
    expect(toExpenseRow(common, false)).toMatchObject({ name: '가상식당 GS', meta: '기타' })
  })

  it('장소가 있으면 장소 이름을 우선하고 상호를 함께 보여 준다', () => {
    expect(toExpenseRow(atPlace, false)).toMatchObject({ name: '불국사', meta: '가상식당 GS · 식사 · 점심' })
  })

  it.each([null, ''])('상호가 %j이면 지금처럼 보여 준다', (merchantName) => {
    expect(toExpenseRow({ ...common, merchantName }, false)).toMatchObject({ name: '기타', meta: '기타' })
    expect(toExpenseRow({ ...atPlace, merchantName }, false)).toMatchObject({ name: '불국사', meta: '식사 · 점심' })
  })

  it('merchantName이 없는 응답은 null로 맞춘다', () => {
    const { merchantName: _omitted, ...withoutField } = common
    const trips = useTripStore()
    trips.workspaces = [{ trip: { id: 't-1' }, places: [], removedPlaces: [], expenses: [] }] as unknown as typeof trips.workspaces
    trips.currentId = 't-1'
    trips.applyExpense(withoutField as Expense)
    expect(trips.current.expenses[0].merchantName).toBeNull()
    expect(toExpenseRow(trips.current.expenses[0], false).name).toBe('기타')
  })
})

describe('내역 검색', () => {
  it('상호·장소·메모·공통 비용 이름을 대소문자 구분 없이 찾는다', () => {
    expect(matchesExpenseKeyword(common, '가상식당')).toBe(true)
    expect(matchesExpenseKeyword(common, 'gs')).toBe(true)
    expect(matchesExpenseKeyword(common, '기타')).toBe(true)
    expect(matchesExpenseKeyword(atPlace, '가상식당')).toBe(true)
    expect(matchesExpenseKeyword(atPlace, '불국사')).toBe(true)
    expect(matchesExpenseKeyword(atPlace, '점심')).toBe(true)
    expect(matchesExpenseKeyword({ ...common, merchantName: null }, '가상식당')).toBe(false)
  })
})
