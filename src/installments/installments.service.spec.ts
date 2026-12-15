import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CATEGORY_REF_INCLUDE } from '../categories/category-ref';
import {
  CATEGORY_FIXTURES,
  findFirstCategoryMock,
  withCategory,
} from '../categories/category.fixtures';
import { PrismaService } from '../prisma/prisma.service';
import { INSTALLMENT_MESSAGES } from './installments.constants';
import { InstallmentPlanRow, InstallmentsService } from './installments.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PLAN_ID = '44444444-4444-4444-8444-444444444444';
const day = (value: string) => new Date(`${value}T00:00:00Z`);

const { SHOPPING, SALARY } = CATEGORY_FIXTURES;

function makePlan(overrides: Partial<InstallmentPlanRow> = {}): InstallmentPlanRow {
  return {
    id: PLAN_ID,
    userId: USER_ID,
    ...withCategory('SHOPPING'),
    totalAmount: 100_000,
    totalMonths: 3,
    startDate: day('2026-12-15'),
    memo: '노트북',
    settledAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function unpaidRow(index: number, date: string, amount: number) {
  return {
    id: `row-${index}`,
    date: day(date),
    amount,
    installmentIndex: index,
    installmentEndIndex: null,
    isPrepaid: false,
  };
}

/** update가 돌려주는 선결제 내역 */
function prepaidRow(amount: number, endIndex: number | null) {
  return {
    id: 'row-2',
    userId: USER_ID,
    type: 'expense',
    date: day('2026-12-18'),
    ...withCategory('SHOPPING'),
    amount,
    memo: '노트북',
    createdAt: new Date(),
    updatedAt: new Date(),
    recurringRuleId: null,
    recurringMonth: null,
    installmentPlanId: PLAN_ID,
    installmentIndex: 2,
    installmentEndIndex: endIndex,
    isPrepaid: true,
    installmentPlan: { totalMonths: 3 },
  };
}

describe('InstallmentsService', () => {
  let service: InstallmentsService;
  let installmentPlan: Record<
    'create' | 'findMany' | 'deleteMany' | 'update' | 'findUniqueOrThrow',
    jest.Mock
  >;
  let transaction: Record<'createManyAndReturn' | 'findMany' | 'update' | 'deleteMany', jest.Mock>;
  let $queryRaw: jest.Mock;
  let category: { findFirst: jest.Mock };

  beforeEach(() => {
    installmentPlan = {
      create: jest.fn(),
      findMany: jest.fn(),
      deleteMany: jest.fn(),
      update: jest.fn(),
      findUniqueOrThrow: jest.fn(),
    };
    transaction = {
      createManyAndReturn: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    };
    $queryRaw = jest.fn().mockResolvedValue([{ id: PLAN_ID }]);
    const tx = { installmentPlan, transaction, $queryRaw };
    const $transaction = jest.fn((fn: (client: typeof tx) => unknown) => fn(tx));
    category = { findFirst: findFirstCategoryMock() };
    service = new InstallmentsService({
      installmentPlan,
      transaction,
      category,
      $transaction,
    } as unknown as PrismaService);
  });

  describe('create', () => {
    const dto = {
      categoryId: SHOPPING.id,
      totalAmount: 100_000,
      totalMonths: 3,
      startDate: '2027-01-31',
      memo: '노트북',
    };

    it('계획과 회차 내역을 만든다(나머지는 1회차, 말일 당김)', async () => {
      installmentPlan.create.mockResolvedValue(makePlan({ startDate: day('2027-01-31') }));
      transaction.createManyAndReturn.mockResolvedValue([]);

      await service.create(USER_ID, dto);

      const { data } = transaction.createManyAndReturn.mock.calls[0][0] as {
        data: { date: Date; amount: number; installmentIndex: number; type: string }[];
      };
      expect(
        data.map((d) => [d.date.toISOString().slice(0, 10), d.amount, d.installmentIndex]),
      ).toEqual([
        ['2027-01-31', 33_334, 1],
        ['2027-02-28', 33_333, 2],
        ['2027-03-31', 33_333, 3],
      ]);
      expect(data.every((d) => d.type === 'expense')).toBe(true);
      expect(installmentPlan.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ categoryId: SHOPPING.id }) as unknown,
        }),
      );
    });

    it('수입 카테고리면 400이고 저장하지 않는다', async () => {
      await expect(service.create(USER_ID, { ...dto, categoryId: SALARY.id })).rejects.toThrow(
        INSTALLMENT_MESSAGES.category,
      );
      expect(installmentPlan.create).not.toHaveBeenCalled();
    });

    it('총액이 개월 수보다 작으면 400이고 저장하지 않는다', async () => {
      await expect(
        service.create(USER_ID, { ...dto, totalAmount: 2, totalMonths: 3 }),
      ).rejects.toThrow(INSTALLMENT_MESSAGES.totalAmountBelowMonths);
      expect(installmentPlan.create).not.toHaveBeenCalled();
    });
  });

  describe('prepay', () => {
    const today = '2026-12-20';

    it('남의 계획이거나 없으면 404', async () => {
      $queryRaw.mockResolvedValue([]);
      await expect(service.prepay(USER_ID, PLAN_ID, { count: 1, today })).rejects.toThrow(
        NotFoundException,
      );
      expect(transaction.update).not.toHaveBeenCalled();
    });

    it('남은 회차가 없으면 400', async () => {
      transaction.findMany.mockResolvedValueOnce([]);
      await expect(service.prepay(USER_ID, PLAN_ID, { count: 1, today })).rejects.toThrow(
        INSTALLMENT_MESSAGES.nothingToPrepay,
      );
    });

    it('count가 남은 회차보다 많으면 400', async () => {
      transaction.findMany.mockResolvedValueOnce([unpaidRow(2, '2027-01-15', 33_333)]);
      await expect(service.prepay(USER_ID, PLAN_ID, { count: 2, today })).rejects.toThrow(
        BadRequestException,
      );
      expect(transaction.update).not.toHaveBeenCalled();
    });

    it('1회차분이면 날짜만 바꾸고 isPrepaid: true', async () => {
      transaction.findMany
        .mockResolvedValueOnce([
          unpaidRow(2, '2027-01-15', 33_333),
          unpaidRow(3, '2027-02-15', 33_333),
        ])
        .mockResolvedValueOnce([]);
      transaction.update.mockResolvedValue(prepaidRow(33_333, null));
      installmentPlan.findUniqueOrThrow.mockResolvedValue(makePlan());

      const result = await service.prepay(USER_ID, PLAN_ID, { count: 1, today });
      expect(result.transaction).toMatchObject({
        isPrepaid: true,
        installmentIndex: 2,
        installmentEndIndex: null,
        installmentTotalMonths: 3,
      });

      expect(transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'row-2' },
          data: { date: day(today), isPrepaid: true },
        }),
      );
      expect(transaction.deleteMany).not.toHaveBeenCalled();
      expect(installmentPlan.update).not.toHaveBeenCalled();
    });

    it('여러 회차면 첫 내역에 합치고 나머지를 지우며, 다 내면 settledAt을 기록한다', async () => {
      transaction.findMany
        .mockResolvedValueOnce([
          unpaidRow(2, '2027-01-15', 33_333),
          unpaidRow(3, '2027-02-15', 33_333),
        ])
        .mockResolvedValueOnce([]);
      transaction.update.mockResolvedValue(prepaidRow(66_666, 3));
      installmentPlan.update.mockResolvedValue(makePlan({ settledAt: new Date() }));

      const result = await service.prepay(USER_ID, PLAN_ID, {
        count: 2,
        today,
        date: '2026-12-18',
      });
      expect(result.plan.status).toBe('settled');

      expect(transaction.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['row-3'] }, userId: USER_ID },
      });
      expect(transaction.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'row-2' },
          data: {
            date: day('2026-12-18'),
            isPrepaid: true,
            amount: 66_666,
            installmentIndex: 2,
            installmentEndIndex: 3,
          },
        }),
      );
      expect(installmentPlan.update).toHaveBeenCalledWith({
        where: { id: PLAN_ID },
        data: { settledAt: expect.any(Date) as Date },
        include: CATEGORY_REF_INCLUDE,
      });
    });
  });

  describe('remove', () => {
    it('소유자 조건으로 지운다', async () => {
      installmentPlan.deleteMany.mockResolvedValue({ count: 1 });
      await service.remove(USER_ID, PLAN_ID);
      expect(installmentPlan.deleteMany).toHaveBeenCalledWith({
        where: { id: PLAN_ID, userId: USER_ID },
      });
    });

    it('없거나 남의 계획이면 404', async () => {
      installmentPlan.deleteMany.mockResolvedValue({ count: 0 });
      await expect(service.remove(USER_ID, PLAN_ID)).rejects.toThrow(INSTALLMENT_MESSAGES.notFound);
    });
  });
});
