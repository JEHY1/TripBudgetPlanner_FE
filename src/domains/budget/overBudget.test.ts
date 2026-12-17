import { describe, expect, it } from 'vitest'
import { isOverBudget } from './overBudget'

describe('isOverBudget', () => {
  it('지출이 예산보다 클 때만 초과다', () => {
    expect(isOverBudget(100_001, 100_000)).toBe(true)
    expect(isOverBudget(100_000, 100_000)).toBe(false)
    expect(isOverBudget(99_999, 100_000)).toBe(false)
  })

  it('예산이 미정이거나 0이면 초과로 보지 않는다', () => {
    expect(isOverBudget(1, null)).toBe(false)
    expect(isOverBudget(1, undefined)).toBe(false)
    expect(isOverBudget(1, 0)).toBe(false)
  })
})
