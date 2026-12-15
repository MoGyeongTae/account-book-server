import { withCategory } from '../categories/category.fixtures';
import { filterProjectedOccurrences, storedRecurringExclusion } from './recurring-filter';
import { ProjectedOccurrence } from './recurring-projection';

function occurrence(
  id: string,
  type: ProjectedOccurrence['type'],
  date: string,
  isUpcoming: boolean,
): ProjectedOccurrence {
  return {
    id,
    ruleId: id,
    month: date.slice(0, 7),
    type,
    date,
    ...withCategory(type === 'income' ? 'SALARY' : 'SUBSCRIPTION'),
    amount: 1000,
    memo: '',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    isUpcoming,
  };
}

// today 2026-12-12 기준: 지난 날, 오늘, 예정
const items = [
  occurrence('income-past', 'income', '2026-12-10', false),
  occurrence('income-today', 'income', '2026-12-12', false),
  occurrence('income-upcoming', 'income', '2026-12-25', true),
  occurrence('expense-past', 'expense', '2026-12-05', false),
  occurrence('expense-today', 'expense', '2026-12-12', false),
  occurrence('expense-upcoming', 'expense', '2026-12-21', true),
];
const ids = (options: Parameters<typeof filterProjectedOccurrences>[1]) =>
  filterProjectedOccurrences(items, options).map((item) => item.id);

describe('filterProjectedOccurrences', () => {
  it('기본값은 모두 포함한다', () => {
    expect(ids({})).toEqual(items.map((item) => item.id));
    expect(
      ids({ includeUpcoming: true, includeRecurringExpense: true, includeRecurringIncome: true }),
    ).toEqual(items.map((item) => item.id));
  });

  it('includeRecurringExpense=false면 지난 날, 오늘, 예정 반복 지출을 모두 뺀다', () => {
    expect(ids({ includeRecurringExpense: false })).toEqual([
      'income-past',
      'income-today',
      'income-upcoming',
    ]);
  });

  it('includeRecurringIncome=false면 지난 날, 오늘, 예정 반복 수입을 모두 뺀다', () => {
    expect(ids({ includeRecurringIncome: false })).toEqual([
      'expense-past',
      'expense-today',
      'expense-upcoming',
    ]);
  });

  it('둘 다 false면 예정 항목이 하나도 남지 않는다', () => {
    expect(ids({ includeRecurringExpense: false, includeRecurringIncome: false })).toEqual([]);
  });

  it('includeUpcoming=false는 기존처럼 isUpcoming만 빼고, 새 필터와 AND로 겹친다', () => {
    expect(ids({ includeUpcoming: false })).toEqual([
      'income-past',
      'income-today',
      'expense-past',
      'expense-today',
    ]);
    expect(ids({ includeUpcoming: false, includeRecurringIncome: false })).toEqual([
      'expense-past',
      'expense-today',
    ]);
  });
});

describe('storedRecurringExclusion', () => {
  it('뺄 것이 없으면 undefined라 기존 조회 조건이 그대로다', () => {
    expect(storedRecurringExclusion({})).toBeUndefined();
    expect(storedRecurringExclusion({ includeUpcoming: false })).toBeUndefined();
    expect(
      storedRecurringExclusion({ includeRecurringExpense: true, includeRecurringIncome: true }),
    ).toBeUndefined();
  });

  it('규칙에 연결된(recurringRuleId가 있는) 내역 중 뺄 유형만 제외한다', () => {
    expect(storedRecurringExclusion({ includeRecurringExpense: false })).toEqual({
      NOT: { recurringRuleId: { not: null }, type: { in: ['expense'] } },
    });
    expect(storedRecurringExclusion({ includeRecurringIncome: false })).toEqual({
      NOT: { recurringRuleId: { not: null }, type: { in: ['income'] } },
    });
    expect(
      storedRecurringExclusion({ includeRecurringExpense: false, includeRecurringIncome: false }),
    ).toEqual({ NOT: { recurringRuleId: { not: null }, type: { in: ['income', 'expense'] } } });
  });
});
