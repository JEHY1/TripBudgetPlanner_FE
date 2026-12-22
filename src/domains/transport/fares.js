import { TRANSPORT_MODES } from './labels'

/**
 * @typedef {import('./labels').TransportMode} TransportMode
 * @typedef {import('./api').TransportFares} TransportFares
 *
 * @typedef {object} FareRow 비교 목록의 한 줄(등급과 운임 하나)
 * @property {string} key
 * @property {TransportMode} mode
 * @property {string} gradeName
 * @property {string} route "서울 → 부산"
 * @property {number | null} adultFare 어른 1명 기준 운임. null이면 운임을 모른다(0원이 아니다)
 * @property {{ departAt: string }[]} departures
 * @property {string | null} basisDate 참고 운임이면 실제로 조회한 날
 * @property {string | null} savedAt 저장해 둔 값이면 받은 시각
 *
 * @typedef {object} FarePick 한 방향에서 고른 금액
 * @property {TransportMode} mode
 * @property {number} adultAmount 어른 1명 금액
 * @property {FareRow | null} row 목록에서 고른 줄. 직접 넣은 금액이면 null
 * @property {string | null} requestKey 그 줄을 조회한 조건. 조건이 바뀌면 고른 것을 뺀다
 *
 * @typedef {{ kind: 'unknown' | 'undecided' | 'fits' | 'already-over' } | { kind: 'over', amount: number }} BudgetFit
 */

/**
 * 한 수단의 조회 결과를 목록의 줄로 바꾼다.
 * @param {TransportFares} fares
 * @returns {FareRow[]}
 */
function toRows(fares) {
  return fares.options.map((option) => ({
    // 서버는 등급과 운임마다 한 줄만 준다.
    key: `${fares.mode}:${option.gradeName}:${option.adultFare}`,
    mode: fares.mode,
    gradeName: option.gradeName,
    route: `${fares.origin.name} → ${fares.destination.name}`,
    adultFare: option.adultFare,
    departures: option.departures,
    basisDate: fares.state === 'REFERENCE' ? fares.basisDate : null,
    savedAt: fares.freshness === 'SAVED' ? fares.fetchedAt : null,
  }))
}

/** @param {FareRow} a @param {FareRow} b */
function compareRows(a, b) {
  if (a.adultFare !== b.adultFare) {
    if (a.adultFare === null) return 1
    if (b.adultFare === null) return -1
    return a.adultFare - b.adultFare
  }
  // 운임이 같으면 먼저 떠나는 것. 시각이 없는 참고 운임은 뒤에 둔다.
  const departA = a.departures[0]?.departAt ?? '9'
  const departB = b.departures[0]?.departAt ?? '9'
  if (departA !== departB) return departA < departB ? -1 : 1
  return (
    TRANSPORT_MODES.indexOf(a.mode) - TRANSPORT_MODES.indexOf(b.mode) || a.gradeName.localeCompare(b.gradeName, 'ko')
  )
}

/**
 * 여러 수단의 결과를 합쳐 공식 기준 운임이 적은 순으로 놓는다. 운임을 모르는 줄은 맨 뒤다.
 * @param {TransportFares[]} results
 */
export const compareFares = (results) => results.flatMap(toRows).sort(compareRows)

/**
 * 조회한 운임을 고치지 않았으면 기준 운임, 아니면 직접 넣은 금액이다.
 * @param {FarePick} pick
 * @returns {'STANDARD_FARE' | 'MANUAL'}
 */
export const sourceOf = (pick) => (pick.row && pick.row.adultFare === pick.adultAmount ? 'STANDARD_FARE' : 'MANUAL')

/**
 * 예산에 더하는 요청의 항목. 금액은 인원을 곱한 합계다.
 * @param {FarePick[]} picks
 * @param {number} people
 */
export const toAdditionItems = (picks, people) =>
  picks.map((pick) => ({ mode: pick.mode, source: sourceOf(pick), amount: pick.adultAmount * people }))

/** @param {{ amount: number }[]} items */
export const totalOf = (items) => items.reduce((sum, item) => sum + item.amount, 0)

/**
 * 더할 금액을 아직 배정하지 않은 예산과 견준다. 예산이 미정이면 견주지 않는다.
 * @param {{ unallocated: number | null } | null} budget 서버의 예산 요약. 아직 모르면 null
 * @param {number} total
 * @returns {BudgetFit}
 */
export function budgetFit(budget, total) {
  if (!budget) return { kind: 'unknown' }
  if (budget.unallocated === null) return { kind: 'undecided' }
  if (budget.unallocated < 0) return { kind: 'already-over' }
  return total > budget.unallocated ? { kind: 'over', amount: total - budget.unallocated } : { kind: 'fits' }
}
