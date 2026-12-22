import { describe, expect, it } from 'vitest'
import { fareOption, transportFares } from '@/test/transportApi'
import { budgetFit, compareFares, sourceOf, toAdditionItems, totalOf } from './fares'
import { departuresText, formatFetchedAt } from './labels'

const names = (results) => compareFares(results).map((row) => `${row.mode} ${row.gradeName}`)

describe('운임 정렬', () => {
  it('수단을 섞어 기준 운임이 적은 순으로 놓고 운임을 모르는 줄은 맨 뒤에 둔다', () => {
    expect(
      names([
        transportFares('TRAIN', [fareOption('무궁화호', 28_600), fareOption('KTX', 54_400), fareOption('관광열차', null)]),
        transportFares('EXPRESS_BUS', [fareOption('일반', 27_000), fareOption('우등', 40_000)]),
      ]),
    ).toEqual(['EXPRESS_BUS 일반', 'TRAIN 무궁화호', 'EXPRESS_BUS 우등', 'TRAIN KTX', 'TRAIN 관광열차'])
  })

  it('운임이 같으면 먼저 떠나는 것, 수단 순서로 놓고 시각이 없는 참고 운임은 뒤에 둔다', () => {
    expect(
      names([
        transportFares('INTERCITY_BUS', [fareOption('일반', 20_000, [])], { state: 'REFERENCE' }),
        transportFares('TRAIN', [fareOption('KTX', 20_000, ['08:00'])]),
        transportFares('EXPRESS_BUS', [fareOption('우등', 20_000, ['08:00'])]),
      ]),
    ).toEqual(['EXPRESS_BUS 우등', 'TRAIN KTX', 'INTERCITY_BUS 일반'])
  })

  it('참고 운임에만 기준일을, 저장한 값에만 받은 시각을 남긴다', () => {
    const [fresh] = compareFares([transportFares('TRAIN', [fareOption('KTX', 1)])])
    expect(fresh).toMatchObject({ basisDate: null, savedAt: null })
    const [old] = compareFares([
      transportFares('TRAIN', [fareOption('KTX', 1, [])], { state: 'REFERENCE', basisDate: '2026-12-22', freshness: 'SAVED' }),
    ])
    expect(old).toMatchObject({ basisDate: '2026-12-22', savedAt: '2026-12-20T05:03:00Z' })
  })
})

describe('더할 금액', () => {
  const [row] = compareFares([transportFares('TRAIN', [fareOption('KTX', 54_400)])])
  const pick = (adultAmount, from = row) => ({ mode: 'TRAIN', adultAmount, row: from, requestKey: null })

  it('조회한 그대로면 기준 운임, 고치거나 직접 넣으면 직접 입력이다', () => {
    expect(sourceOf(pick(54_400))).toBe('STANDARD_FARE')
    expect(sourceOf(pick(50_000))).toBe('MANUAL')
    expect(sourceOf(pick(54_400, null))).toBe('MANUAL')
    expect(sourceOf(pick(54_400, { ...row, adultFare: null }))).toBe('MANUAL')
  })

  it('방향마다 인원을 곱하고 왕복을 합친다', () => {
    const items = toAdditionItems([pick(54_400), pick(30_000, null)], 3)
    expect(items).toEqual([
      { mode: 'TRAIN', source: 'STANDARD_FARE', amount: 163_200 },
      { mode: 'TRAIN', source: 'MANUAL', amount: 90_000 },
    ])
    expect(totalOf(items)).toBe(253_200)
  })
})

describe('배정하지 않은 예산과 비교', () => {
  it('넘을 때만 넘은 금액을 준다', () => {
    expect(budgetFit({ unallocated: 100 }, 100)).toEqual({ kind: 'fits' })
    expect(budgetFit({ unallocated: 100 }, 130)).toEqual({ kind: 'over', amount: 30 })
    expect(budgetFit({ unallocated: -1 }, 10)).toEqual({ kind: 'already-over' })
  })
  it('예산이 미정이거나 아직 모르면 비교하지 않는다', () => {
    expect(budgetFit({ unallocated: null }, 100)).toEqual({ kind: 'undecided' })
    expect(budgetFit(null, 100)).toEqual({ kind: 'unknown' })
  })
})

describe('표시 글', () => {
  it('받은 시각은 서울 시각으로 쓴다', () => {
    expect(formatFetchedAt('2026-12-20T15:03:00Z')).toBe('12.21(월) 00:03')
  })
  it('출발 시각을 요약한다', () => {
    expect(departuresText([])).toBe('')
    expect(departuresText(fareOption('KTX', 1, ['09:00']).departures)).toBe('09:00 출발')
    expect(departuresText(fareOption('KTX', 1, ['05:13', '22:30']).departures)).toBe('05:13~22:30 출발 · 2편')
  })
})
