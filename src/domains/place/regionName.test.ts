import { describe, expect, it } from 'vitest'
import { shortRegionName } from './regionName'

describe('shortRegionName', () => {
  it('통합 지역을 줄인다', () => {
    expect(shortRegionName('전남광주통합특별시')).toBe('전남광주')
  })

  it('통합 전 BE가 주는 두 이름도 그대로 줄인다', () => {
    expect(shortRegionName('광주광역시')).toBe('광주')
    expect(shortRegionName('전라남도')).toBe('전남')
  })

  it('모르는 이름은 그대로 쓴다', () => {
    expect(shortRegionName('새로운특별시')).toBe('새로운특별시')
    expect(shortRegionName('광주시')).toBe('광주시')
  })
})
