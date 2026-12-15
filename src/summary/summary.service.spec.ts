import { UnauthorizedException } from '@nestjs/common';
import {
  CATEGORY_FIXTURES,
  findManyCategoriesMock,
  summaryCategoryOf,
  withCategory,
} from '../categories/category.fixtures';
import { PrismaService } from '../prisma/prisma.service';
import { SummaryService } from './summary.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const day = (value: string) => new Date(`${value}T00:00:00Z`);

describe('SummaryService', () => {
  let service: SummaryService;
  let groupBy: jest.Mock;
  let findUnique: jest.Mock;
  let ruleFindMany: jest.Mock;

  beforeEach(() => {
    groupBy = jest.fn();
    findUnique = jest.fn().mockResolvedValue({ budgetCycleStartDay: 1 });
    // 반복 규칙이 없으면 예정 항목 없이 기존과 같습니다.
    service = new SummaryService({
      transaction: { groupBy, findMany: jest.fn().mockResolvedValue([]) },
      user: { findUnique },
      recurringRule: { findMany: (ruleFindMany = jest.fn().mockResolvedValue([])) },
      recurringSkip: { findMany: jest.fn().mockResolvedValue([]) },
      category: { findMany: findManyCategoriesMock() },
    } as unknown as PrismaService);
  });

  it('시작일 1이면 그 달 1일 ~ 말일 범위로 type·카테고리, date·type 두 번 집계한다', async () => {
    groupBy.mockResolvedValue([]);

    await service.monthly(USER_ID, '2024-02');

    const where = { userId: USER_ID, date: { gte: day('2024-02-01'), lte: day('2024-02-29') } };
    expect(groupBy).toHaveBeenCalledWith({
      by: ['type', 'categoryId'],
      where,
      _sum: { amount: true },
    });
    expect(groupBy).toHaveBeenCalledWith({ by: ['date', 'type'], where, _sum: { amount: true } });
  });

  it('내역이 없으면 0과 빈 배열', async () => {
    groupBy.mockResolvedValue([]);

    await expect(service.monthly(USER_ID, '2026-12')).resolves.toEqual({
      month: '2026-12',
      incomeTotal: 0,
      expenseTotal: 0,
      balance: 0,
      byCategory: [],
      byDate: [],
      cycleStartDay: 1,
      period: { from: '2026-12-01', to: '2026-12-31' },
    });
  });

  it('예산 시작일이 25면 전달 25일 ~ 그 달 24일을 집계하고 byDate가 두 달에 걸친다', async () => {
    findUnique.mockResolvedValue({ budgetCycleStartDay: 25 });
    groupBy
      .mockResolvedValueOnce([
        { type: 'expense', categoryId: CATEGORY_FIXTURES.FOOD.id, _sum: { amount: 3000 } },
      ])
      .mockResolvedValueOnce([
        { date: day('2026-12-24'), type: 'expense', _sum: { amount: 2000 } },
        { date: day('2026-11-25'), type: 'expense', _sum: { amount: 1000 } },
      ]);

    const result = await service.monthly(USER_ID, '2026-12');

    const where = { userId: USER_ID, date: { gte: day('2026-11-25'), lte: day('2026-12-24') } };
    expect(groupBy).toHaveBeenCalledWith(expect.objectContaining({ where }));
    expect(result).toMatchObject({
      month: '2026-12',
      expenseTotal: 3000,
      cycleStartDay: 25,
      period: { from: '2026-11-25', to: '2026-12-24' },
      byDate: [
        { date: '2026-11-25', income: 0, expense: 1000 },
        { date: '2026-12-24', income: 0, expense: 2000 },
      ],
    });
  });

  it('사용자가 지워졌으면 401이고 집계하지 않는다', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.monthly(USER_ID, '2026-12')).rejects.toThrow(UnauthorizedException);
    expect(groupBy).not.toHaveBeenCalled();
  });

  it('집계 결과를 합계와 정렬된 목록으로 바꾼다', async () => {
    groupBy
      .mockResolvedValueOnce([
        { type: 'expense', categoryId: CATEGORY_FIXTURES.FOOD.id, _sum: { amount: 30000 } },
        { type: 'expense', categoryId: CATEGORY_FIXTURES.MEDICAL.id, _sum: { amount: 50000 } },
        { type: 'income', categoryId: CATEGORY_FIXTURES.SALARY.id, _sum: { amount: 100000 } },
        { type: 'expense', categoryId: CATEGORY_FIXTURES.TRANSPORT.id, _sum: { amount: 30000 } },
      ])
      .mockResolvedValueOnce([
        { date: day('2026-12-10'), type: 'expense', _sum: { amount: 80000 } },
        { date: day('2026-12-01'), type: 'income', _sum: { amount: 100000 } },
        { date: day('2026-12-10'), type: 'income', _sum: { amount: 0 } },
        { date: day('2026-12-01'), type: 'expense', _sum: { amount: 30000 } },
      ]);

    const result = await service.monthly(USER_ID, '2026-12');

    expect(result).toEqual({
      month: '2026-12',
      incomeTotal: 100000,
      expenseTotal: 110000,
      balance: -10000,
      byCategory: [
        { type: 'income', ...summaryCategoryOf('SALARY'), total: 100000 },
        { type: 'expense', ...summaryCategoryOf('MEDICAL'), total: 50000 },
        { type: 'expense', ...summaryCategoryOf('FOOD'), total: 30000 },
        { type: 'expense', ...summaryCategoryOf('TRANSPORT'), total: 30000 },
      ],
      byDate: [
        { date: '2026-12-01', income: 100000, expense: 30000 },
        { date: '2026-12-10', income: 0, expense: 80000 },
      ],
      cycleStartDay: 1,
      period: { from: '2026-12-01', to: '2026-12-31' },
    });
  });

  describe('반복 규칙 예정 항목', () => {
    const rule = (id: string, overrides: object) => ({
      id,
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
    });

    beforeEach(() => {
      findUnique.mockResolvedValue({ budgetCycleStartDay: 25 });
      ruleFindMany.mockResolvedValue([
        rule('33333333-3333-4333-8333-333333333333', {
          type: 'income',
          ...withCategory('SALARY'),
          amount: 1_200_000,
          dayOfMonth: 10,
        }),
        rule('44444444-4444-4444-8444-444444444444', { dayOfMonth: 21 }),
      ]);
    });

    function mockGroups(): void {
      groupBy
        .mockResolvedValueOnce([
          {
            type: 'expense',
            categoryId: CATEGORY_FIXTURES.SUBSCRIPTION.id,
            _sum: { amount: 1000 },
          },
        ])
        .mockResolvedValueOnce([
          { date: day('2026-12-10'), type: 'expense', _sum: { amount: 1000 } },
        ]);
    }

    it('기간 안의 예정 항목을 합계·카테고리·날짜에 더한다', async () => {
      mockGroups();
      // 시작일 25의 2026-12: 2026-11-25 ~ 2026-12-24
      const result = await service.monthly(USER_ID, '2026-12', { today: '2026-12-15' });
      expect(result).toMatchObject({
        incomeTotal: 1_200_000,
        expenseTotal: 44000,
        balance: 1_200_000 - 44000,
        byCategory: [
          { type: 'income', ...summaryCategoryOf('SALARY'), total: 1_200_000 },
          { type: 'expense', ...summaryCategoryOf('SUBSCRIPTION'), total: 44000 },
        ],
        byDate: [
          { date: '2026-12-10', income: 1_200_000, expense: 1000 },
          { date: '2026-12-21', income: 0, expense: 43000 },
        ],
      });
    });

    it('includeRecurringExpense=false면 저장된 반복 지출을 집계 조건에서 빼고 예정 반복 지출도 날짜와 관계없이 뺀다', async () => {
      groupBy
        .mockResolvedValueOnce([
          { type: 'expense', categoryId: CATEGORY_FIXTURES.FOOD.id, _sum: { amount: 1000 } },
        ])
        .mockResolvedValueOnce([
          { date: day('2026-12-10'), type: 'expense', _sum: { amount: 1000 } },
        ]);
      const result = await service.monthly(USER_ID, '2026-12', {
        today: '2026-12-15',
        includeRecurringExpense: false,
      });
      const where = {
        userId: USER_ID,
        date: { gte: day('2026-11-25'), lte: day('2026-12-24') },
        NOT: { recurringRuleId: { not: null }, type: { in: ['expense'] } },
      };
      expect(groupBy).toHaveBeenCalledWith({
        by: ['type', 'categoryId'],
        where,
        _sum: { amount: true },
      });
      expect(groupBy).toHaveBeenCalledWith({ by: ['date', 'type'], where, _sum: { amount: true } });
      expect(result).toMatchObject({
        incomeTotal: 1_200_000,
        expenseTotal: 1000,
        balance: 1_199_000,
        byCategory: [
          { type: 'income', ...summaryCategoryOf('SALARY'), total: 1_200_000 },
          { type: 'expense', ...summaryCategoryOf('FOOD'), total: 1000 },
        ],
        byDate: [{ date: '2026-12-10', income: 1_200_000, expense: 1000 }],
      });
    });

    it('includeRecurringIncome=false면 지난 날의 반복 수입도 빼고, 둘 다 false면 일반 내역만 남는다', async () => {
      mockGroups();
      const result = await service.monthly(USER_ID, '2026-12', {
        today: '2026-12-15',
        includeRecurringIncome: false,
      });
      expect(groupBy.mock.calls[0][0].where.NOT).toEqual({
        recurringRuleId: { not: null },
        type: { in: ['income'] },
      });
      expect(result).toMatchObject({
        incomeTotal: 0,
        expenseTotal: 44000,
        balance: -44000,
        byCategory: [{ type: 'expense', ...summaryCategoryOf('SUBSCRIPTION'), total: 44000 }],
        byDate: [
          { date: '2026-12-10', income: 0, expense: 1000 },
          { date: '2026-12-21', income: 0, expense: 43000 },
        ],
      });

      mockGroups();
      const both = await service.monthly(USER_ID, '2026-12', {
        today: '2026-12-15',
        includeRecurringIncome: false,
        includeRecurringExpense: false,
      });
      expect(both).toMatchObject({
        incomeTotal: 0,
        expenseTotal: 1000,
        balance: -1000,
        byDate: [{ date: '2026-12-10', income: 0, expense: 1000 }],
      });
    });

    it('includeUpcoming=false면 today 뒤의 예정 항목을 모든 합계에서 뺀다', async () => {
      mockGroups();
      const result = await service.monthly(USER_ID, '2026-12', {
        today: '2026-12-15',
        includeUpcoming: false,
      });
      expect(result).toMatchObject({
        incomeTotal: 1_200_000,
        expenseTotal: 1000,
        balance: 1_199_000,
        byCategory: [
          { type: 'income', ...summaryCategoryOf('SALARY'), total: 1_200_000 },
          { type: 'expense', ...summaryCategoryOf('SUBSCRIPTION'), total: 1000 },
        ],
        byDate: [{ date: '2026-12-10', income: 1_200_000, expense: 1000 }],
      });
    });
  });
});
