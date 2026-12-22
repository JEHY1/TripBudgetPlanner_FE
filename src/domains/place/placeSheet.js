/**
 * 담은 장소의 상세를 여는 주소의 쿼리. 관광지와 공연은 번호 체계가 달라 서로 다른 시트로 연다.
 * 어느 쪽인지 모르면 열 상세가 없어 null이다.
 * @param {{ attractionId: string | null, performanceId: string | null }} place
 * @returns {{ sheet: 'place' | 'performance', id: string } | null}
 */
export function placeSheetQuery({ attractionId, performanceId }) {
  if (performanceId) return { sheet: 'performance', id: performanceId }
  return attractionId ? { sheet: 'place', id: attractionId } : null
}
