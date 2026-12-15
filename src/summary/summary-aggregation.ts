import { TransactionType } from '@prisma/client';
import { TRANSACTION_TYPES } from '../categories/categories.constants';
import { CategoryTotalDto } from './dto/monthly-summary-response.dto';

/** 합계에 더할 금액 한 건: 저장된 내역의 GROUP BY 결과 또는 반복 규칙 예정 항목 */
export interface AmountEntry {
  type: TransactionType;
  categoryId: string;
  amount: number;
}

/** byCategory에 붙일 카테고리 정보. 사용자의 카테고리를 한 번 읽어 id로 찾습니다. */
export interface CategoryInfo {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
}

export interface CategorySummary {
  incomeTotal: number;
  expenseTotal: number;
  balance: number;
  byCategory: CategoryTotalDto[];
}

/**
 * 금액들을 type·카테고리별로 더해 합계를 만듭니다. 월별 요약과 추이가 함께 써서 두 결과가 항상 같습니다.
 * byCategory는 income 먼저, 그 안에서 합계 내림차순, 같으면 카테고리 순서(sortOrder), 이름 순서입니다.
 * categories에 없는 id(읽는 사이에 지워진 경우)는 이름 '', 색 ''로 둡니다.
 */
export function summarizeCategories(
  entries: Iterable<AmountEntry>,
  categories: ReadonlyMap<string, CategoryInfo>,
): CategorySummary {
  const totals = new Map<string, CategoryTotalDto & { sortOrder: number }>();
  for (const { type, categoryId, amount } of entries) {
    const key = `${type}:${categoryId}`;
    let entry = totals.get(key);
    if (!entry) {
      const info = categories.get(categoryId);
      entry = {
        type,
        categoryId,
        categoryName: info?.name ?? '',
        categoryColor: info?.color ?? '',
        total: 0,
        sortOrder: info?.sortOrder ?? Number.MAX_SAFE_INTEGER,
      };
      totals.set(key, entry);
    }
    entry.total += amount;
  }

  const byCategory = [...totals.values()]
    .sort(
      (a, b) =>
        TRANSACTION_TYPES.indexOf(a.type) - TRANSACTION_TYPES.indexOf(b.type) ||
        b.total - a.total ||
        a.sortOrder - b.sortOrder ||
        a.categoryName.localeCompare(b.categoryName) ||
        a.categoryId.localeCompare(b.categoryId),
    )
    .map(({ type, categoryId, categoryName, categoryColor, total }) => ({
      type,
      categoryId,
      categoryName,
      categoryColor,
      total,
    }));

  const sums: Record<TransactionType, number> = { income: 0, expense: 0 };
  for (const { type, total } of byCategory) {
    sums[type] += total;
  }
  return {
    incomeTotal: sums.income,
    expenseTotal: sums.expense,
    balance: sums.income - sums.expense,
    byCategory,
  };
}
