/** 예산 기록 한 건 (amount null은 그 달부터 해제) */
export interface BudgetRecord {
  /** "YYYY-MM" */
  month: string;
  amount: number | null;
}

/**
 * 연속한 months(오름차순)의 각 달에 적용되는 예산 금액입니다. BudgetsService.get과 같은 규칙입니다.
 * - 그 달 기록이 있으면 그 금액, 없으면 이전 달 중 가장 최근 기록을 이어받습니다.
 * - 가장 최근 기록이 null(해제)이면 예산이 없습니다(null).
 * before는 months[0]보다 앞선 가장 최근 기록(없으면 null), records는 months 범위 안의 기록입니다.
 */
export function carryOverBudgets(
  months: readonly string[],
  before: BudgetRecord | null,
  records: readonly BudgetRecord[],
): (number | null)[] {
  const byMonth = new Map(records.map((record) => [record.month, record.amount]));
  let current = before?.amount ?? null;
  return months.map((month) => {
    if (byMonth.has(month)) {
      current = byMonth.get(month) ?? null;
    }
    return current;
  });
}
