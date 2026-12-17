/**
 * 예산 "초과" 판정. 서버 `BUDGET_EXCEEDED`와 같이 지출이 예산보다 **클 때만** 초과다
 * (같으면 초과가 아니다). 예산이 미정(null)이거나 0 이하면 비교하지 않는다.
 */
export function isOverBudget(spent: number, budget: number | null | undefined): boolean {
  return budget != null && budget > 0 && spent > budget
}
