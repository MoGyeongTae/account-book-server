import { Prisma, TransactionType } from '@prisma/client';
import { ProjectedOccurrence } from './recurring-projection';

/** 목록과 요약이 함께 쓰는 반복 항목 필터. 모두 기본 true이고, 셋을 AND로 겹쳐 씁니다. */
export interface RecurringFilterOptions {
  /** false면 날짜가 today 뒤인 예정 항목(isUpcoming: true)을 뺍니다. */
  includeUpcoming?: boolean;
  /** false면 반복 지출(isRecurring: true, type expense)을 날짜와 관계없이 모두 뺍니다. */
  includeRecurringExpense?: boolean;
  /** false면 반복 수입(isRecurring: true, type income)을 날짜와 관계없이 모두 뺍니다. */
  includeRecurringIncome?: boolean;
}

/** 반복 항목을 통째로 뺄 거래 유형 */
function excludedRecurringTypes(options: RecurringFilterOptions): TransactionType[] {
  const types: TransactionType[] = [];
  if (options.includeRecurringIncome === false) types.push(TransactionType.income);
  if (options.includeRecurringExpense === false) types.push(TransactionType.expense);
  return types;
}

/**
 * 저장된 내역 조회 조건에 더할 제외 조건입니다. 뺄 것이 없으면 undefined라 기존 쿼리와 같습니다.
 * 저장된 내역의 isRecurring은 recurringRuleId !== null이므로, 규칙이 지워져 null이 된 발생분은 일반 내역으로 남습니다.
 */
export function storedRecurringExclusion(
  options: RecurringFilterOptions,
): Prisma.TransactionWhereInput | undefined {
  const types = excludedRecurringTypes(options);
  if (types.length === 0) {
    return undefined;
  }
  return { NOT: { recurringRuleId: { not: null }, type: { in: types } } };
}

/** 예정 항목(항상 isRecurring: true)에 세 필터를 적용합니다. */
export function filterProjectedOccurrences(
  items: ProjectedOccurrence[],
  options: RecurringFilterOptions,
): ProjectedOccurrence[] {
  const includeUpcoming = options.includeUpcoming ?? true;
  const types = excludedRecurringTypes(options);
  return items.filter(
    (item) => (includeUpcoming || !item.isUpcoming) && !types.includes(item.type),
  );
}
