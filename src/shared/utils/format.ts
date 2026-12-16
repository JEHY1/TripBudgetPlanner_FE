/** 30000 → "30,000원" */
export function formatWon(amount: number): string {
  return `${Math.round(amount).toLocaleString('ko-KR')}원`
}

/** 30000 → "30,000" */
export function formatNumber(amount: number): string {
  return Math.round(amount).toLocaleString('ko-KR')
}

/** 0~1 비율을 CSS width 문자열로 (0~100% 클램프) */
export function toPercentWidth(ratio: number): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0))
  return `${(clamped * 100).toFixed(1)}%`
}
