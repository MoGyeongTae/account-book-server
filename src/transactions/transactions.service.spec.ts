import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CATEGORY_MESSAGES,
  CATEGORY_TYPE_MISMATCH_MESSAGE,
} from '../categories/categories.constants';
import {
  CATEGORY_FIXTURES,
  findFirstCategoryMock,
  withCategory,
} from '../categories/category.fixtures';
import { formatDateOnly } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import { MESSAGES } from './transactions.constants';
import {
  resolveListRange,
  TRANSACTION_INCLUDE,
  TransactionRow,
  TransactionsService,
} from './transactions.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const TX_ID = '22222222-2222-4222-8222-222222222222';

const { FOOD, SALARY, SHOPPING } = CATEGORY_FIXTURES;

function makeRow(overrides: Partial<TransactionRow> = {}): TransactionRow {
  return {
    id: TX_ID,
    userId: USER_ID,
    type: 'expense',
    date: new Date('2026-12-10T00:00:00Z'),
    ...withCategory('FOOD'),
    amount: 12000,
    memo: '점심',
    createdAt: new Date(),
    updatedAt: new Date(),
    recurringRuleId: null,
    recurringMonth: null,
    installmentPlanId: null,
    installmentIndex: null,
    installmentEndIndex: null,
    isPrepaid: false,
    ...overrides,
  };
}

function range(query: Parameters<typeof resolveListRange>[0]) {
  const { start, end } = resolveListRange(query);
  return [formatDateOnly(start), formatDateOnly(end)];
}

function expectBadRequest(fn: () => unknown, message: string) {
  expect(fn).toThrow(BadRequestException);
  expect(fn).toThrow(message);
}

describe('resolveListRange', () => {
  it('month는 그 달 1일부터 말일까지다', () => {
    expect(range({ month: '2026-02' })).toEqual(['2026-02-01', '2026-02-28']);
  });

  it('from/to는 양 끝을 포함한다', () => {
    expect(range({ from: '2026-12-10', to: '2026-12-10' })).toEqual(['2026-12-10', '2026-12-10']);
  });

  it('최대 1년(다음 해 같은 날짜 전날)까지 허용한다', () => {
    expect(range({ from: '2026-01-01', to: '2026-12-31' })).toEqual(['2026-01-01', '2026-12-31']);
    expectBadRequest(
      () => resolveListRange({ from: '2026-01-01', to: '2027-01-01' }),
      MESSAGES.rangeTooLong,
    );
  });

  it('month와 from/to를 함께 보내면 400', () => {
    expectBadRequest(
      () => resolveListRange({ month: '2026-12', from: '2026-12-01' }),
      MESSAGES.rangeConflict,
    );
  });

  it.each([{}, { from: '2026-12-01' }, { to: '2026-12-01' }])('%j는 400', (query) => {
    expectBadRequest(() => resolveListRange(query), MESSAGES.rangeRequired);
  });

  it('from > to면 400', () => {
    expectBadRequest(
      () => resolveListRange({ from: '2026-12-02', to: '2026-12-01' }),
      MESSAGES.rangeOrder,
    );
  });
});

describe('TransactionsService', () => {
  let service: TransactionsService;
  let transaction: {
    findMany: jest.Mock;
    findFirst: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    deleteMany: jest.Mock;
  };
  let recurringRule: { findMany: jest.Mock };
  let recurringSkip: { upsert: jest.Mock };
  let category: { findFirst: jest.Mock };
  let $transaction: jest.Mock;

  beforeEach(() => {
    transaction = {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    };
    // 반복 규칙이 없으면 예정 항목 없이 기존과 같습니다.
    recurringRule = { findMany: jest.fn().mockResolvedValue([]) };
    recurringSkip = { upsert: jest.fn() };
    category = { findFirst: findFirstCategoryMock() };
    $transaction = jest.fn().mockResolvedValue([]);
    service = new TransactionsService({
      transaction,
      recurringRule,
      recurringSkip,
      category,
      $transaction,
    } as unknown as PrismaService);
  });

  describe('list', () => {
    it('본인 데이터만 날짜·생성 시각 내림차순으로 조회하고 date를 YYYY-MM-DD로 준다', async () => {
      transaction.findMany.mockResolvedValue([makeRow()]);

      const result = await service.list(USER_ID, { month: '2026-12' });

      expect(transaction.findMany).toHaveBeenCalledWith({
        where: {
          userId: USER_ID,
          date: {
            gte: new Date('2026-12-01T00:00:00Z'),
            lte: new Date('2026-12-31T00:00:00Z'),
          },
        },
        include: TRANSACTION_INCLUDE,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(result).toEqual([
        {
          id: TX_ID,
          type: 'expense',
          date: '2026-12-10',
          ...withCategory('FOOD'),
          amount: 12000,
          memo: '점심',
          isRecurring: false,
          recurringRuleId: null,
          recurringMonth: null,
          isUpcoming: false,
          installmentPlanId: null,
          installmentIndex: null,
          installmentEndIndex: null,
          installmentTotalMonths: null,
          isPrepaid: false,
        },
      ]);
    });
  });

  describe('list와 반복 규칙', () => {
    const RULE_ID = '33333333-3333-4333-8333-333333333333';
    const rule = {
      id: RULE_ID,
      userId: USER_ID,
      type: 'income',
      ...withCategory('SALARY'),
      amount: 1_200_000,
      memo: '월급',
      dayOfMonth: 10,
      startMonth: '2026-01',
      endMonth: null,
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date(),
    };

    beforeEach(() => {
      recurringRule.findMany.mockResolvedValue([
        rule,
        { ...rule, id: '44444444-4444-4444-8444-444444444444', dayOfMonth: 20 },
      ]);
      transaction.findMany
        .mockResolvedValueOnce([
          makeRow({ date: new Date('2026-12-15T00:00:00Z') }),
          makeRow({
            id: '55555555-5555-4555-8555-555555555555',
            date: new Date('2026-12-10T00:00:00Z'),
            createdAt: new Date('2025-01-01T00:00:00Z'),
          }),
        ])
        .mockResolvedValueOnce([]);
      (recurringSkip as unknown as { findMany: jest.Mock }).findMany = jest
        .fn()
        .mockResolvedValue([]);
    });

    it('예정 항목을 날짜 내림차순으로 끼워 넣고 today 뒤는 isUpcoming', async () => {
      const result = await service.list(USER_ID, { month: '2026-12', today: '2026-12-15' });
      expect(result.map((t) => [t.id, t.date, t.isUpcoming])).toEqual([
        ['recurring:44444444-4444-4444-8444-444444444444:2026-12', '2026-12-20', true],
        [TX_ID, '2026-12-15', false],
        // 같은 날짜는 생성 시각 내림차순: 규칙(2026-01-01)이 내역(2025-01-01)보다 먼저
        [`recurring:${RULE_ID}:2026-12`, '2026-12-10', false],
        ['55555555-5555-4555-8555-555555555555', '2026-12-10', false],
      ]);
      expect(result[2]).toEqual({
        id: `recurring:${RULE_ID}:2026-12`,
        type: 'income',
        date: '2026-12-10',
        ...withCategory('SALARY'),
        amount: 1_200_000,
        memo: '월급',
        isRecurring: true,
        recurringRuleId: RULE_ID,
        recurringMonth: '2026-12',
        isUpcoming: false,
        installmentPlanId: null,
        installmentIndex: null,
        installmentEndIndex: null,
        installmentTotalMonths: null,
        isPrepaid: false,
      });
    });

    it('includeUpcoming=false면 isUpcoming 항목을 뺀다', async () => {
      const result = await service.list(USER_ID, {
        month: '2026-12',
        today: '2026-12-15',
        includeUpcoming: false,
      });
      expect(result.map((t) => t.id)).toEqual([
        TX_ID,
        `recurring:${RULE_ID}:2026-12`,
        '55555555-5555-4555-8555-555555555555',
      ]);
    });
  });

  describe('list와 반복 항목 필터', () => {
    const where = {
      userId: USER_ID,
      date: { gte: new Date('2026-12-01T00:00:00Z'), lte: new Date('2026-12-31T00:00:00Z') },
    };
    const rule = (id: string, type: 'income' | 'expense', dayOfMonth: number) => ({
      id,
      userId: USER_ID,
      type,
      ...withCategory(type === 'income' ? 'SALARY' : 'SUBSCRIPTION'),
      amount: 1000,
      memo: '',
      dayOfMonth,
      startMonth: '2026-01',
      endMonth: null,
      isActive: true,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date(),
    });

    beforeEach(() => {
      recurringRule.findMany.mockResolvedValue([
        rule('a0000000-0000-4000-8000-000000000001', 'income', 10),
        rule('a0000000-0000-4000-8000-000000000002', 'expense', 5),
        rule('a0000000-0000-4000-8000-000000000003', 'expense', 21),
      ]);
      transaction.findMany.mockResolvedValueOnce([makeRow()]).mockResolvedValueOnce([]);
      (recurringSkip as unknown as { findMany: jest.Mock }).findMany = jest
        .fn()
        .mockResolvedValue([]);
    });

    it('includeRecurringExpense=false면 저장된 반복 지출을 조회 조건에서 빼고 예정 반복 지출도 날짜와 관계없이 뺀다', async () => {
      const result = await service.list(USER_ID, {
        month: '2026-12',
        today: '2026-12-12',
        includeRecurringExpense: false,
      });
      expect(transaction.findMany).toHaveBeenNthCalledWith(1, {
        where: { ...where, NOT: { recurringRuleId: { not: null }, type: { in: ['expense'] } } },
        include: TRANSACTION_INCLUDE,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(result.map((t) => [t.type, t.isRecurring])).toEqual([
        ['expense', false],
        ['income', true],
      ]);
    });

    it('includeRecurringIncome=false면 반복 수입만 빼고, 둘 다 false면 일반 내역만 남는다', async () => {
      const result = await service.list(USER_ID, {
        month: '2026-12',
        today: '2026-12-12',
        includeRecurringIncome: false,
      });
      expect(transaction.findMany).toHaveBeenNthCalledWith(1, {
        where: { ...where, NOT: { recurringRuleId: { not: null }, type: { in: ['income'] } } },
        include: TRANSACTION_INCLUDE,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(result.map((t) => [t.date, t.type, t.isRecurring])).toEqual([
        ['2026-12-21', 'expense', true],
        ['2026-12-10', 'expense', false],
        ['2026-12-05', 'expense', true],
      ]);

      transaction.findMany.mockReset().mockResolvedValueOnce([makeRow()]).mockResolvedValueOnce([]);
      const both = await service.list(USER_ID, {
        month: '2026-12',
        today: '2026-12-12',
        includeRecurringIncome: false,
        includeRecurringExpense: false,
      });
      expect(both.map((t) => t.id)).toEqual([TX_ID]);
    });
  });

  describe('search의 kind', () => {
    const RULE_ID = '33333333-3333-4333-8333-333333333333';
    const RANGE = { from: '2026-11-01', to: '2026-12-31' };
    const stored = [
      makeRow({ id: 'single', amount: 1 }),
      makeRow({ id: 'edited', amount: 20, recurringRuleId: RULE_ID, recurringMonth: '2026-12' }),
      makeRow({
        id: 'installment',
        amount: 300,
        installmentPlanId: 'plan',
        installmentIndex: 1,
        installmentPlan: { totalMonths: 3 },
      }),
    ];
    const VIRTUAL_ID = `recurring:${RULE_ID}:2026-11`;

    type NullFilter = null | { not: null } | undefined;
    const matches = (value: string | null, filter: NullFilter) =>
      filter === undefined || (filter === null ? value === null : value !== null);

    beforeEach(() => {
      recurringRule.findMany.mockResolvedValue([
        {
          id: RULE_ID,
          type: 'expense',
          ...withCategory('FOOD'),
          amount: 4000,
          memo: '정기',
          dayOfMonth: 10,
          startMonth: '2026-11',
          endMonth: null,
          isActive: true,
          createdAt: new Date(),
        },
      ]);
      // 검색 조회와, 예정 항목 계산이 저장된 발생분을 찾는 조회(recurringMonth 조건)를 흉내 냅니다.
      transaction.findMany.mockImplementation(({ where }: { where: Record<string, NullFilter> }) =>
        Promise.resolve(
          'recurringMonth' in where
            ? stored.filter((row) => row.recurringRuleId !== null)
            : stored.filter(
                (row) =>
                  matches(row.installmentPlanId, where.installmentPlanId) &&
                  matches(row.recurringRuleId, where.recurringRuleId),
              ),
        ),
      );
      (recurringSkip as unknown as { findMany: jest.Mock }).findMany = jest
        .fn()
        .mockResolvedValue([]);
    });

    it.each([
      ['single', ['single'], 1],
      ['recurring', ['edited', VIRTUAL_ID], 4020],
      ['installment', ['installment'], 300],
      [undefined, ['edited', 'installment', 'single', VIRTUAL_ID], 4321],
    ] as const)('%s: 항목, totalCount, summary', async (kind, expected, expense) => {
      const body = await service.search(USER_ID, { ...RANGE, kind });
      expect(body.items.map((item) => item.id).sort()).toEqual([...expected].sort());
      expect(body.totalCount).toBe(expected.length);
      expect(body.summary).toEqual({
        expense,
        income: 0,
        balance: -expense,
        expenseCount: expected.length,
        incomeCount: 0,
      });
    });
  });

  describe('toTransactionResponse', () => {
    it('규칙이 지워져 recurringRuleId가 null이면 일반 내역으로 보인다', async () => {
      transaction.findMany.mockResolvedValue([makeRow({ recurringMonth: '2026-12' })]);
      const [row] = await service.list(USER_ID, { month: '2026-12' });
      expect(row).toMatchObject({
        isRecurring: false,
        recurringRuleId: null,
        recurringMonth: null,
      });
    });
  });

  describe('create', () => {
    it('날짜를 UTC 자정으로 저장한다', async () => {
      transaction.create.mockResolvedValue(makeRow());

      await service.create(USER_ID, {
        type: 'expense',
        date: '2026-12-10',
        categoryId: FOOD.id,
        amount: 12000,
        memo: '',
      });

      expect(category.findFirst).toHaveBeenCalledWith({ where: { id: FOOD.id, userId: USER_ID } });
      expect(transaction.create).toHaveBeenCalledWith({
        data: {
          userId: USER_ID,
          type: 'expense',
          date: new Date('2026-12-10T00:00:00Z'),
          categoryId: FOOD.id,
          amount: 12000,
          memo: '',
        },
        include: TRANSACTION_INCLUDE,
      });
    });

    it('type과 카테고리 유형이 맞지 않으면 400이고 저장하지 않는다', async () => {
      await expect(
        service.create(USER_ID, {
          type: 'income',
          date: '2026-12-10',
          categoryId: FOOD.id,
          amount: 1,
          memo: '',
        }),
      ).rejects.toThrow(CATEGORY_TYPE_MISMATCH_MESSAGE);
      expect(transaction.create).not.toHaveBeenCalled();
    });

    it('없거나 다른 사람의 카테고리면 400이고 저장하지 않는다', async () => {
      category.findFirst.mockResolvedValueOnce(null);
      await expect(
        service.create(USER_ID, {
          type: 'expense',
          date: '2026-12-10',
          categoryId: FOOD.id,
          amount: 1,
          memo: '',
        }),
      ).rejects.toThrow(CATEGORY_MESSAGES.categoryNotFound);
      expect(transaction.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('없거나 남의 내역이면 404', async () => {
      transaction.findFirst.mockResolvedValue(null);

      await expect(service.update(USER_ID, TX_ID, { amount: 1 })).rejects.toThrow(
        NotFoundException,
      );
      expect(transaction.findFirst).toHaveBeenCalledWith({ where: { id: TX_ID, userId: USER_ID } });
      expect(transaction.update).not.toHaveBeenCalled();
    });

    it('type만 바꿔도 기존 카테고리와 합쳐 검사한다', async () => {
      transaction.findFirst.mockResolvedValue(
        makeRow({ type: 'expense', ...withCategory('FOOD') }),
      );

      await expect(service.update(USER_ID, TX_ID, { type: 'income' })).rejects.toThrow(
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
      expect(transaction.update).not.toHaveBeenCalled();
    });

    it('categoryId만 바꿔도 기존 type과 합쳐 검사한다', async () => {
      transaction.findFirst.mockResolvedValue(
        makeRow({ type: 'expense', ...withCategory('FOOD') }),
      );

      await expect(service.update(USER_ID, TX_ID, { categoryId: SALARY.id })).rejects.toThrow(
        BadRequestException,
      );
      expect(transaction.update).not.toHaveBeenCalled();
    });

    it('type과 categoryId를 보내지 않으면 카테고리를 다시 읽지 않는다', async () => {
      transaction.findFirst.mockResolvedValue(makeRow());
      transaction.update.mockResolvedValue(makeRow({ amount: 3 }));

      await service.update(USER_ID, TX_ID, { amount: 3 });
      expect(category.findFirst).not.toHaveBeenCalled();
    });

    it('보낸 필드만 바꾸고 소유자 조건으로 수정한다', async () => {
      transaction.findFirst.mockResolvedValue(makeRow());
      transaction.update.mockResolvedValue(makeRow({ type: 'income', ...withCategory('SALARY') }));

      const result = await service.update(USER_ID, TX_ID, {
        type: 'income',
        categoryId: SALARY.id,
        date: '2026-12-01',
      });

      expect(transaction.update).toHaveBeenCalledWith({
        where: { id: TX_ID, userId: USER_ID },
        data: {
          type: 'income',
          categoryId: SALARY.id,
          amount: undefined,
          memo: undefined,
          date: new Date('2026-12-01T00:00:00Z'),
        },
        include: TRANSACTION_INCLUDE,
      });
      expect(result).toMatchObject(withCategory('SALARY'));
    });

    it('할부 회차 내역은 금액, 날짜, 카테고리, 메모를 고칠 수 있다', async () => {
      const PLAN_ID = '44444444-4444-4444-8444-444444444444';
      const installment = { installmentPlanId: PLAN_ID, installmentIndex: 2 };
      transaction.findFirst.mockResolvedValue(makeRow(installment));
      transaction.update.mockResolvedValue({
        ...makeRow({ ...installment, amount: 5000, ...withCategory('SHOPPING') }),
        installmentPlan: { totalMonths: 3 },
      });

      const result = await service.update(USER_ID, TX_ID, {
        amount: 5000,
        categoryId: SHOPPING.id,
        date: '2026-12-20',
        memo: '수정',
      });

      expect(result).toMatchObject({
        amount: 5000,
        ...withCategory('SHOPPING'),
        installmentPlanId: PLAN_ID,
        installmentIndex: 2,
        installmentEndIndex: null,
        installmentTotalMonths: 3,
        isPrepaid: false,
      });
    });

    it('할부 회차 내역을 수입으로 바꾸면 400이고 저장하지 않는다', async () => {
      transaction.findFirst.mockResolvedValue(
        makeRow({ installmentPlanId: '44444444-4444-4444-8444-444444444444', installmentIndex: 1 }),
      );

      await expect(
        service.update(USER_ID, TX_ID, { type: 'income', categoryId: SALARY.id }),
      ).rejects.toThrow(MESSAGES.installmentType);
      expect(transaction.update).not.toHaveBeenCalled();
    });

    it('조회 뒤 지워져 update가 P2025면 404', async () => {
      transaction.findFirst.mockResolvedValue(makeRow());
      transaction.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('not found', {
          code: 'P2025',
          clientVersion: 'test',
        }),
      );

      await expect(service.update(USER_ID, TX_ID, { amount: 2 })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('remove', () => {
    it('소유자 조건으로 지운다', async () => {
      transaction.findFirst.mockResolvedValue(makeRow());
      transaction.deleteMany.mockResolvedValue({ count: 1 });

      await service.remove(USER_ID, TX_ID);

      expect(transaction.deleteMany).toHaveBeenCalledWith({
        where: { id: TX_ID, userId: USER_ID },
      });
    });

    it('없거나 남의 내역이면 404이고 지우지 않는다', async () => {
      transaction.findFirst.mockResolvedValue(null);
      await expect(service.remove(USER_ID, TX_ID)).rejects.toThrow(MESSAGES.notFound);
      expect(transaction.deleteMany).not.toHaveBeenCalled();
    });

    it('반복 규칙 발생분이면 그 달을 건너뛴 것으로 기록하며 지운다', async () => {
      const RULE_ID = '33333333-3333-4333-8333-333333333333';
      transaction.findFirst.mockResolvedValue(
        makeRow({ recurringRuleId: RULE_ID, recurringMonth: '2026-12' }),
      );
      await service.remove(USER_ID, TX_ID);
      expect(recurringSkip.upsert).toHaveBeenCalledWith({
        where: { ruleId_month: { ruleId: RULE_ID, month: '2026-12' } },
        create: { userId: USER_ID, ruleId: RULE_ID, month: '2026-12' },
        update: {},
      });
      expect(transaction.deleteMany).toHaveBeenCalledWith({
        where: { id: TX_ID, userId: USER_ID },
      });
      expect($transaction).toHaveBeenCalledTimes(1);
    });

    it('지운 것이 없으면 404', async () => {
      transaction.findFirst.mockResolvedValue(makeRow());
      transaction.deleteMany.mockResolvedValue({ count: 0 });

      await expect(service.remove(USER_ID, TX_ID)).rejects.toThrow(MESSAGES.notFound);
    });
  });
});
