import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CATEGORY_TYPE_MISMATCH_MESSAGE } from '../categories/categories.constants';
import { CATEGORY_REF_INCLUDE } from '../categories/category-ref';
import {
  CATEGORY_FIXTURES,
  findFirstCategoryMock,
  withCategory,
} from '../categories/category.fixtures';
import { currentMonthInSeoul } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import { RECURRING_MESSAGES } from './recurring.constants';
import { TRANSACTION_INCLUDE, TransactionRow } from '../transactions/transactions.service';
import { RecurringRuleRow, RecurringService } from './recurring.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const RULE_ID = '33333333-3333-4333-8333-333333333333';
const TX_ID = '22222222-2222-4222-8222-222222222222';
const day = (value: string) => new Date(`${value}T00:00:00Z`);

const { SALARY, SUBSCRIPTION, SHOPPING } = CATEGORY_FIXTURES;

function makeRule(overrides: Partial<RecurringRuleRow> = {}): RecurringRuleRow {
  return {
    id: RULE_ID,
    userId: USER_ID,
    type: 'expense',
    ...withCategory('SUBSCRIPTION'),
    amount: 43000,
    memo: '인터넷',
    dayOfMonth: 31,
    startMonth: '2026-01',
    endMonth: '2026-12',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function makeTx(overrides: Partial<TransactionRow> = {}): TransactionRow {
  return {
    id: TX_ID,
    userId: USER_ID,
    type: 'expense',
    date: day('2026-04-30'),
    ...withCategory('SUBSCRIPTION'),
    amount: 43000,
    memo: '인터넷',
    createdAt: new Date(),
    updatedAt: new Date(),
    recurringRuleId: RULE_ID,
    recurringMonth: '2026-04',
    installmentPlanId: null,
    installmentIndex: null,
    installmentEndIndex: null,
    isPrepaid: false,
    ...overrides,
  };
}

describe('RecurringService', () => {
  let service: RecurringService;
  let recurringRule: Record<
    'findMany' | 'findFirst' | 'create' | 'update' | 'deleteMany',
    jest.Mock
  >;
  let recurringSkip: Record<'deleteMany' | 'upsert', jest.Mock>;
  let transaction: Record<'findUnique' | 'upsert' | 'deleteMany', jest.Mock>;
  let category: { findFirst: jest.Mock };
  let $transaction: jest.Mock;

  beforeEach(() => {
    recurringRule = {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    };
    recurringSkip = { deleteMany: jest.fn(), upsert: jest.fn() };
    transaction = { findUnique: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() };
    category = { findFirst: findFirstCategoryMock() };
    $transaction = jest.fn();
    service = new RecurringService({
      recurringRule,
      recurringSkip,
      transaction,
      category,
      $transaction,
    } as unknown as PrismaService);
  });

  describe('list', () => {
    it('활성 규칙만 type별로 더한다', async () => {
      recurringRule.findMany.mockResolvedValue([
        makeRule({ type: 'income', ...withCategory('SALARY'), amount: 1_200_000 }),
        makeRule({ amount: 43000 }),
        makeRule({ amount: 10000, isActive: false }),
      ]);
      const result = await service.list(USER_ID);
      expect(recurringRule.findMany).toHaveBeenCalledWith({
        where: { userId: USER_ID },
        include: CATEGORY_REF_INCLUDE,
        orderBy: [{ dayOfMonth: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      expect(result.monthlyIncomeTotal).toBe(1_200_000);
      expect(result.monthlyExpenseTotal).toBe(43000);
      expect(result.rules).toHaveLength(3);
      expect(result.rules[0]).toMatchObject(withCategory('SALARY'));
    });
  });

  describe('create', () => {
    const base = {
      type: 'expense' as const,
      categoryId: SUBSCRIPTION.id,
      amount: 43000,
      memo: '',
      dayOfMonth: 21,
    };

    it('startMonth를 빼면 KST 이번 달, endMonth를 빼면 null', async () => {
      recurringRule.create.mockResolvedValue(makeRule());
      await service.create(USER_ID, base);
      expect(recurringRule.create).toHaveBeenCalledWith({
        data: { userId: USER_ID, ...base, startMonth: currentMonthInSeoul(), endMonth: null },
        include: CATEGORY_REF_INCLUDE,
      });
    });

    it('type과 카테고리 유형이 맞지 않으면 400', async () => {
      await expect(service.create(USER_ID, { ...base, categoryId: SALARY.id })).rejects.toThrow(
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
      expect(recurringRule.create).not.toHaveBeenCalled();
    });

    it('endMonth < startMonth면 400, 같으면 된다', async () => {
      await expect(
        service.create(USER_ID, { ...base, startMonth: '2026-12', endMonth: '2026-11' }),
      ).rejects.toThrow(RECURRING_MESSAGES.monthOrder);
      recurringRule.create.mockResolvedValue(makeRule());
      await expect(
        service.create(USER_ID, { ...base, startMonth: '2026-12', endMonth: '2026-12' }),
      ).resolves.toBeDefined();
    });
  });

  describe('update', () => {
    it('없거나 남의 규칙이면 404', async () => {
      recurringRule.findFirst.mockResolvedValue(null);
      await expect(service.update(USER_ID, RULE_ID, { amount: 1 })).rejects.toThrow(
        NotFoundException,
      );
      expect(recurringRule.findFirst).toHaveBeenCalledWith({
        where: { id: RULE_ID, userId: USER_ID },
      });
    });

    it('type만 바꿔도 기존 카테고리와 합쳐 검사한다', async () => {
      recurringRule.findFirst.mockResolvedValue(makeRule());
      await expect(service.update(USER_ID, RULE_ID, { type: 'income' })).rejects.toThrow(
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
    });

    it('type과 categoryId를 함께 바꾸면 새 카테고리로 저장한다', async () => {
      recurringRule.findFirst.mockResolvedValue(makeRule());
      recurringRule.update.mockResolvedValue(
        makeRule({ type: 'income', ...withCategory('SALARY') }),
      );
      const result = await service.update(USER_ID, RULE_ID, {
        type: 'income',
        categoryId: SALARY.id,
      });
      expect(recurringRule.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ type: 'income', categoryId: SALARY.id }) as unknown,
          include: CATEGORY_REF_INCLUDE,
        }),
      );
      expect(result).toMatchObject({ type: 'income', ...withCategory('SALARY') });
    });

    it('startMonth만 바꿔도 기존 endMonth와 합쳐 검사한다', async () => {
      recurringRule.findFirst.mockResolvedValue(makeRule({ endMonth: '2026-12' }));
      await expect(service.update(USER_ID, RULE_ID, { startMonth: '2027-01' })).rejects.toThrow(
        RECURRING_MESSAGES.monthOrder,
      );
    });

    it('endMonth null로 끝을 없애고 isActive를 바꾼다', async () => {
      recurringRule.findFirst.mockResolvedValue(makeRule());
      recurringRule.update.mockResolvedValue(makeRule({ endMonth: null, isActive: false }));
      const result = await service.update(USER_ID, RULE_ID, { endMonth: null, isActive: false });
      expect(recurringRule.update).toHaveBeenCalledWith({
        where: { id: RULE_ID, userId: USER_ID },
        data: expect.objectContaining({
          endMonth: null,
          isActive: false,
          amount: undefined,
        }) as unknown,
        include: CATEGORY_REF_INCLUDE,
      });
      expect(result).toMatchObject({ endMonth: null, isActive: false });
    });
  });

  describe('remove', () => {
    it('지운 것이 없으면 404', async () => {
      recurringRule.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.remove(USER_ID, RULE_ID)).rejects.toThrow(RECURRING_MESSAGES.notFound);
      expect(recurringRule.deleteMany).toHaveBeenCalledWith({
        where: { id: RULE_ID, userId: USER_ID },
      });
    });
  });

  describe('putOccurrence', () => {
    beforeEach(() => {
      recurringRule.findFirst.mockResolvedValue(makeRule());
      $transaction.mockResolvedValue([{ count: 0 }, makeTx()]);
    });

    it('본문이 비면 규칙 값과 말일로 당긴 날짜로 저장하고 건너뛰기를 지운다', async () => {
      transaction.findUnique.mockResolvedValue(null);
      const result = await service.putOccurrence(USER_ID, RULE_ID, '2026-04', {});

      const data = {
        type: 'expense',
        categoryId: SUBSCRIPTION.id,
        date: day('2026-04-30'),
        amount: 43000,
        memo: '인터넷',
      };
      expect(recurringSkip.deleteMany).toHaveBeenCalledWith({
        where: { ruleId: RULE_ID, month: '2026-04' },
      });
      expect(transaction.upsert).toHaveBeenCalledWith({
        where: {
          recurringRuleId_recurringMonth: { recurringRuleId: RULE_ID, recurringMonth: '2026-04' },
        },
        create: { userId: USER_ID, recurringRuleId: RULE_ID, recurringMonth: '2026-04', ...data },
        update: data,
        include: TRANSACTION_INCLUDE,
      });
      expect(result).toMatchObject({
        id: TX_ID,
        isRecurring: true,
        recurringRuleId: RULE_ID,
        recurringMonth: '2026-04',
        isUpcoming: false,
      });
    });

    it('뺀 필드는 이미 저장한 발생분의 값을 쓴다', async () => {
      transaction.findUnique.mockResolvedValue(
        makeTx({ amount: 50000, memo: '요금 인상', date: day('2026-04-20') }),
      );
      await service.putOccurrence(USER_ID, RULE_ID, '2026-04', { memo: '수정' });
      expect(transaction.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({
            amount: 50000,
            memo: '수정',
            date: day('2026-04-20'),
          }) as unknown,
        }),
      );
    });

    it('date가 그 달 밖이면 400', async () => {
      transaction.findUnique.mockResolvedValue(null);
      await expect(
        service.putOccurrence(USER_ID, RULE_ID, '2026-04', { date: '2026-05-01' }),
      ).rejects.toThrow(RECURRING_MESSAGES.occurrenceDate);
      expect($transaction).not.toHaveBeenCalled();
    });

    it('규칙 type에 맞지 않는 카테고리는 400', async () => {
      transaction.findUnique.mockResolvedValue(null);
      await expect(
        service.putOccurrence(USER_ID, RULE_ID, '2026-04', { categoryId: SALARY.id }),
      ).rejects.toThrow(CATEGORY_TYPE_MISMATCH_MESSAGE);
    });

    it('categoryId를 보내면 그 카테고리로 저장한다', async () => {
      transaction.findUnique.mockResolvedValue(makeTx());
      await service.putOccurrence(USER_ID, RULE_ID, '2026-04', { categoryId: SHOPPING.id });
      expect(transaction.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({ categoryId: SHOPPING.id }) as unknown,
        }),
      );
    });

    it.each(['2025-12', '2027-01'])('규칙 기간 밖의 달(%s)은 400', async (month) => {
      await expect(service.putOccurrence(USER_ID, RULE_ID, month, {})).rejects.toThrow(
        BadRequestException,
      );
      expect(transaction.findUnique).not.toHaveBeenCalled();
    });

    it('없거나 남의 규칙이면 404', async () => {
      recurringRule.findFirst.mockResolvedValue(null);
      await expect(service.putOccurrence(USER_ID, RULE_ID, '2026-04', {})).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('skipOccurrence', () => {
    it('건너뛰기를 upsert하고 그 달 저장분을 지운다', async () => {
      recurringRule.findFirst.mockResolvedValue(makeRule());
      $transaction.mockResolvedValue([]);
      await service.skipOccurrence(USER_ID, RULE_ID, '2026-04');
      expect(recurringSkip.upsert).toHaveBeenCalledWith({
        where: { ruleId_month: { ruleId: RULE_ID, month: '2026-04' } },
        create: { userId: USER_ID, ruleId: RULE_ID, month: '2026-04' },
        update: {},
      });
      expect(transaction.deleteMany).toHaveBeenCalledWith({
        where: { userId: USER_ID, recurringRuleId: RULE_ID, recurringMonth: '2026-04' },
      });
      expect($transaction).toHaveBeenCalledTimes(1);
    });

    it('규칙 기간 밖의 달은 400', async () => {
      recurringRule.findFirst.mockResolvedValue(makeRule());
      await expect(service.skipOccurrence(USER_ID, RULE_ID, '2027-01')).rejects.toThrow(
        RECURRING_MESSAGES.monthOutOfRange,
      );
    });
  });
});
