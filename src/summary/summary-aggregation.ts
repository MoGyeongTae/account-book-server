import { TransactionCategory, TransactionType } from '@prisma/client';
import { ALL_CATEGORIES, TRANSACTION_TYPES } from '../categories/categories.constants';
import { CategoryTotalDto } from './dto/monthly-summary-response.dto';

/** 합계에 더할 금액 한 건: 저장된 내역의 GROUP BY 결과 또는 반복 규칙 예정 항목 */
export interface AmountEntry {
  type: TransactionType;
  category: TransactionCategory;
  amount: number;
}

export interface CategorySummary {
  incomeTotal: number;
  expenseTotal: number;
  balance: number;
  byCategory: CategoryTotalDto[];
}

/**
 * 금액들을 type·category별로 더해 합계를 만듭니다. 월별 요약과 추이가 함께 써서 두 결과가 항상 같습니다.
 * byCategory는 income 먼저, 그 안에서 합계 내림차순, 같으면 카테고리 정의 순서입니다.
 */
export function summarizeCategories(entries: Iterable<AmountEntry>): CategorySummary {
  const categories = new Map<string, CategoryTotalDto>();
  for (const { type, category, amount } of entries) {
    const key = `${type}:${category}`;
    const entry = categories.get(key) ?? { type, category, total: 0 };
    entry.total += amount;
    categories.set(key, entry);
  }

  const byCategory = [...categories.values()].sort(
    (a, b) =>
      TRANSACTION_TYPES.indexOf(a.type) - TRANSACTION_TYPES.indexOf(b.type) ||
      b.total - a.total ||
      ALL_CATEGORIES.indexOf(a.category) - ALL_CATEGORIES.indexOf(b.category),
  );

  const totals: Record<TransactionType, number> = { income: 0, expense: 0 };
  for (const { type, total } of byCategory) {
    totals[type] += total;
  }
  return {
    incomeTotal: totals.income,
    expenseTotal: totals.expense,
    balance: totals.income - totals.expense,
    byCategory,
  };
}
