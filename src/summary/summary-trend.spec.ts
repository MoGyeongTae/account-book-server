import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import {
  CATEGORY_FIXTURES,
  findManyCategoriesMock,
  summaryCategoryOf,
  withCategory,
} from '../categories/category.fixtures';
import { PrismaService } from '../prisma/prisma.service';
import { SummaryService, trendStats } from './summary.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const RULE_ID = '33333333-3333-4333-8333-333333333333';
const day = (value: string) => new Date(`${value}T00:00:00Z`);

describe('SummaryService.trend', () => {
  let service: SummaryService;
  let mocks: Record<string, jest.Mock>;

  beforeEach(() => {
    mocks = {
      userFindUnique: jest.fn().mockResolvedValue({ budgetCycleStartDay: 1 }),
      groupBy: jest.fn().mockResolvedValue([]),
      transactionFindMany: jest.fn().mockResolvedValue([]),
      ruleFindMany: jest.fn().mockResolvedValue([]),
      skipFindMany: jest.fn().mockResolvedValue([]),
      budgetFindFirst: jest.fn().mockResolvedValue(null),
      budgetFindMany: jest.fn().mockResolvedValue([]),
      categoryFindMany: findManyCategoriesMock(),
    };
    service = new SummaryService({
      user: { findUnique: mocks.userFindUnique },
      transaction: { groupBy: mocks.groupBy, findMany: mocks.transactionFindMany },
      recurringRule: { findMany: mocks.ruleFindMany },
      recurringSkip: { findMany: mocks.skipFindMany },
      monthlyBudget: { findFirst: mocks.budgetFindFirst, findMany: mocks.budgetFindMany },
      category: { findMany: mocks.categoryFindMany },
    } as unknown as PrismaService);
  });

  const totalCalls = () =>
    Object.values(mocks).reduce((count, mock) => count + mock.mock.calls.length, 0);

  it('기본 6개월: month로 끝나는 달을 오름차순으로, 전체 범위를 한 번에 집계한다', async () => {
    const result = await service.trend(USER_ID, '2026-12');

    expect(result.items.map((item) => item.month)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    expect(result).toMatchObject({ endMonth: '2026-12', months: 6, cycleStartDay: 1 });
    expect(result.items[0].period).toEqual({ from: '2026-07-01', to: '2026-07-31' });
    expect(result.items[5].period).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(mocks.groupBy).toHaveBeenCalledTimes(1);
    expect(mocks.groupBy).toHaveBeenCalledWith({
      by: ['date', 'type', 'categoryId'],
      where: { userId: USER_ID, date: { gte: day('2026-07-01'), lte: day('2026-12-31') } },
      _sum: { amount: true },
    });
    expect(mocks.budgetFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: USER_ID, month: { lt: '2026-07' } } }),
    );
    expect(mocks.budgetFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: USER_ID, month: { gte: '2026-07', lte: '2026-12' } },
      }),
    );
  });

  it('연도 경계: 2026-02, 6개월 → 2025-09 ~ 2026-02', async () => {
    const result = await service.trend(USER_ID, '2026-02', 6);
    expect(result.items.map((item) => item.month)).toEqual([
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
      '2026-02',
    ]);
    expect(result.items[5].period).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('months 2와 12', async () => {
    expect((await service.trend(USER_ID, '2026-12', 2)).items.map((i) => i.month)).toEqual([
      '2026-11',
      '2026-12',
    ]);
    const twelve = await service.trend(USER_ID, '2026-12', 12);
    expect(twelve.months).toBe(12);
    expect(twelve.items[0].month).toBe('2026-01');
  });

  it('쿼리 수는 months와 관계없이 같다(달마다 쿼리하지 않는다)', async () => {
    mocks.ruleFindMany.mockResolvedValue([rule({})]);
    await service.trend(USER_ID, '2026-12', 2);
    const forTwo = totalCalls();
    jest.clearAllMocks();
    await service.trend(USER_ID, '2026-12', 12);
    expect(totalCalls()).toBe(forTwo);
    // 사용자 1, GROUP BY 1, 규칙 1, 저장된 발생분 1, 건너뛰기 1, 예산 2, 카테고리 1
    expect(forTwo).toBe(8);
  });

  it('예산 시작일 25면 각 달 기간이 전달 25일 ~ 그 달 24일이고 날짜로 달을 나눈다', async () => {
    mocks.userFindUnique.mockResolvedValue({ budgetCycleStartDay: 25 });
    mocks.groupBy.mockResolvedValue([
      {
        date: day('2026-11-24'),
        type: 'expense',
        categoryId: CATEGORY_FIXTURES.FOOD.id,
        _sum: { amount: 1000 },
      },
      {
        date: day('2026-11-25'),
        type: 'expense',
        categoryId: CATEGORY_FIXTURES.FOOD.id,
        _sum: { amount: 2000 },
      },
      {
        date: day('2026-11-30'),
        type: 'expense',
        categoryId: CATEGORY_FIXTURES.FOOD.id,
        _sum: { amount: 500 },
      },
      {
        date: day('2026-12-24'),
        type: 'income',
        categoryId: CATEGORY_FIXTURES.SALARY.id,
        _sum: { amount: 9000 },
      },
    ]);

    const result = await service.trend(USER_ID, '2026-12', 2);

    expect(mocks.groupBy.mock.calls[0][0].where.date).toEqual({
      gte: day('2026-10-25'),
      lte: day('2026-12-24'),
    });
    expect(result.items).toEqual([
      {
        month: '2026-11',
        period: { from: '2026-10-25', to: '2026-11-24' },
        incomeTotal: 0,
        expenseTotal: 1000,
        balance: -1000,
        budgetAmount: null,
        byCategory: [{ type: 'expense', ...summaryCategoryOf('FOOD'), total: 1000 }],
      },
      {
        month: '2026-12',
        period: { from: '2026-11-25', to: '2026-12-24' },
        incomeTotal: 9000,
        expenseTotal: 2500,
        balance: 6500,
        budgetAmount: null,
        byCategory: [
          { type: 'income', ...summaryCategoryOf('SALARY'), total: 9000 },
          { type: 'expense', ...summaryCategoryOf('FOOD'), total: 2500 },
        ],
      },
    ]);
  });

  function rule(overrides: object) {
    return {
      id: RULE_ID,
      type: 'expense',
      ...withCategory('SUBSCRIPTION'),
      amount: 43000,
      memo: '인터넷',
      dayOfMonth: 21,
      startMonth: '2026-01',
      endMonth: null,
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      ...overrides,
    };
  }

  describe('반복 예정 항목과 필터', () => {
    beforeEach(() => {
      mocks.ruleFindMany.mockResolvedValue([
        rule({}),
        rule({
          id: '44444444-4444-4444-8444-444444444444',
          type: 'income',
          ...withCategory('SALARY'),
          amount: 1_000_000,
          dayOfMonth: 10,
        }),
      ]);
      // 2026-11 발생분은 저장되어 있어 예정 항목에서 빠지고 GROUP BY에 들어갑니다.
      mocks.transactionFindMany.mockResolvedValue([
        { recurringRuleId: RULE_ID, recurringMonth: '2026-11' },
      ]);
      mocks.groupBy.mockResolvedValue([
        {
          date: day('2026-11-21'),
          type: 'expense',
          categoryId: CATEGORY_FIXTURES.SUBSCRIPTION.id,
          _sum: { amount: 40000 },
        },
      ]);
    });

    it('예정 항목을 날짜의 달에 더하고 저장된 발생분은 한 번만 센다', async () => {
      const result = await service.trend(USER_ID, '2026-12', 2, { today: '2026-12-15' });
      expect(
        result.items.map(({ incomeTotal, expenseTotal }) => [incomeTotal, expenseTotal]),
      ).toEqual([
        [1_000_000, 40000],
        [1_000_000, 43000],
      ]);
      expect(mocks.transactionFindMany.mock.calls[0][0].where.recurringMonth).toEqual({
        in: ['2026-11', '2026-12'],
      });
    });

    it('includeUpcoming=false면 today 뒤의 예정 항목만 뺀다', async () => {
      const result = await service.trend(USER_ID, '2026-12', 2, {
        today: '2026-12-15',
        includeUpcoming: false,
      });
      expect(result.items[1]).toMatchObject({ incomeTotal: 1_000_000, expenseTotal: 0 });
      expect(result.items[0]).toMatchObject({ incomeTotal: 1_000_000, expenseTotal: 40000 });
    });

    it('includeRecurringExpense=false / includeRecurringIncome=false는 월별 요약과 같은 조건을 쓴다', async () => {
      mocks.groupBy.mockResolvedValue([]);
      const noExpense = await service.trend(USER_ID, '2026-12', 2, {
        today: '2026-12-15',
        includeRecurringExpense: false,
      });
      expect(mocks.groupBy.mock.calls[0][0].where.NOT).toEqual({
        recurringRuleId: { not: null },
        type: { in: ['expense'] },
      });
      expect(noExpense.items.map((item) => item.expenseTotal)).toEqual([0, 0]);
      expect(noExpense.items.map((item) => item.incomeTotal)).toEqual([1_000_000, 1_000_000]);

      const noIncome = await service.trend(USER_ID, '2026-12', 2, {
        today: '2026-12-15',
        includeRecurringIncome: false,
      });
      expect(mocks.groupBy.mock.calls[1][0].where.NOT).toEqual({
        recurringRuleId: { not: null },
        type: { in: ['income'] },
      });
      expect(noIncome.items.map((item) => item.incomeTotal)).toEqual([0, 0]);
      expect(noIncome.items.map((item) => item.expenseTotal)).toEqual([0, 43000]);
    });
  });

  it('예산 이월, 변경, 해제가 budgetAmount와 예산 통계에 반영된다', async () => {
    mocks.budgetFindFirst.mockResolvedValue({ month: '2026-03', amount: 50000 });
    mocks.budgetFindMany.mockResolvedValue([
      { month: '2026-09', amount: 30000 },
      { month: '2026-11', amount: null },
    ]);
    mocks.groupBy.mockResolvedValue(
      ['2026-07-05', '2026-08-05', '2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'].map(
        (date, index) => ({
          date: day(date),
          type: 'expense',
          categoryId: CATEGORY_FIXTURES.FOOD.id,
          _sum: { amount: [40000, 60000, 30000, 30001, 10000, 10000][index] },
        }),
      ),
    );

    const result = await service.trend(USER_ID, '2026-12', 6);

    expect(result.items.map((item) => item.budgetAmount)).toEqual([
      50000,
      50000,
      30000,
      30000,
      null,
      null,
    ]);
    expect(result.stats).toEqual({
      averageExpense: Math.round((40000 + 60000 + 30000 + 30001 + 10000 + 10000) / 6),
      maxExpenseMonth: { month: '2026-08', expenseTotal: 60000 },
      minExpenseMonth: { month: '2026-12', expenseTotal: 10000 },
      budgetTrackedMonths: 4,
      budgetAchievedMonths: 2,
    });
  });

  it('빈 계정이면 0과 null', async () => {
    const result = await service.trend(USER_ID, '2026-12');
    expect(
      result.items.every((item) => item.expenseTotal === 0 && item.byCategory.length === 0),
    ).toBe(true);
    expect(result.stats).toEqual({
      averageExpense: 0,
      maxExpenseMonth: null,
      minExpenseMonth: null,
      budgetTrackedMonths: 0,
      budgetAchievedMonths: 0,
    });
  });

  it('사용자가 지워졌으면 401이고 집계하지 않는다', async () => {
    mocks.userFindUnique.mockResolvedValue(null);
    await expect(service.trend(USER_ID, '2026-12')).rejects.toThrow(UnauthorizedException);
    expect(mocks.groupBy).not.toHaveBeenCalled();
  });

  it.each(['2026-13', '0001-03'])('month %p로 기간을 만들 수 없으면 400', async (month) => {
    await expect(service.trend(USER_ID, month, 6)).rejects.toThrow(BadRequestException);
    expect(mocks.userFindUnique).not.toHaveBeenCalled();
  });
});

describe('trendStats', () => {
  const item = (month: string, expenseTotal: number, budgetAmount: number | null = null) => ({
    month,
    expenseTotal,
    budgetAmount,
  });

  it('최대/최소가 같으면 최근 달, 지출 0인 달은 최대/최소에서 빼지만 평균에는 넣는다', () => {
    expect(
      trendStats([
        item('2026-09', 0),
        item('2026-10', 500),
        item('2026-11', 100),
        item('2026-12', 500),
        item('2027-01', 100),
      ]),
    ).toMatchObject({
      averageExpense: 240,
      maxExpenseMonth: { month: '2026-12', expenseTotal: 500 },
      minExpenseMonth: { month: '2027-01', expenseTotal: 100 },
    });
  });

  it('평균은 반올림하고, 예산과 같은 지출은 달성이다', () => {
    expect(
      trendStats([item('2026-11', 1, 1), item('2026-12', 2, 1), item('2027-01', 2, null)]),
    ).toEqual({
      averageExpense: 2,
      maxExpenseMonth: { month: '2027-01', expenseTotal: 2 },
      minExpenseMonth: { month: '2026-11', expenseTotal: 1 },
      budgetTrackedMonths: 2,
      budgetAchievedMonths: 1,
    });
  });
});
