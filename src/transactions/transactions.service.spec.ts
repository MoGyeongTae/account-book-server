import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma, Transaction } from '@prisma/client';
import { CATEGORY_TYPE_MISMATCH_MESSAGE } from '../categories/categories.constants';
import { formatDateOnly } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import { MESSAGES } from './transactions.constants';
import { resolveListRange, TransactionsService } from './transactions.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const TX_ID = '22222222-2222-4222-8222-222222222222';

function makeRow(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: TX_ID,
    userId: USER_ID,
    type: 'expense',
    date: new Date('2026-12-10T00:00:00Z'),
    category: 'FOOD',
    amount: 12000,
    memo: '점심',
    createdAt: new Date(),
    updatedAt: new Date(),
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

  beforeEach(() => {
    transaction = {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    };
    service = new TransactionsService({ transaction } as unknown as PrismaService);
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
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
      });
      expect(result).toEqual([
        {
          id: TX_ID,
          type: 'expense',
          date: '2026-12-10',
          category: 'FOOD',
          amount: 12000,
          memo: '점심',
        },
      ]);
    });
  });

  describe('create', () => {
    it('날짜를 UTC 자정으로 저장한다', async () => {
      transaction.create.mockResolvedValue(makeRow());

      await service.create(USER_ID, {
        type: 'expense',
        date: '2026-12-10',
        category: 'FOOD',
        amount: 12000,
        memo: '',
      });

      expect(transaction.create).toHaveBeenCalledWith({
        data: {
          userId: USER_ID,
          type: 'expense',
          date: new Date('2026-12-10T00:00:00Z'),
          category: 'FOOD',
          amount: 12000,
          memo: '',
        },
      });
    });

    it('type과 category가 맞지 않으면 400이고 저장하지 않는다', async () => {
      await expect(
        service.create(USER_ID, {
          type: 'income',
          date: '2026-12-10',
          category: 'FOOD',
          amount: 1,
          memo: '',
        }),
      ).rejects.toThrow(CATEGORY_TYPE_MISMATCH_MESSAGE);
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

    it('type만 바꿔도 기존 category와 합쳐 검사한다', async () => {
      transaction.findFirst.mockResolvedValue(makeRow({ type: 'expense', category: 'FOOD' }));

      await expect(service.update(USER_ID, TX_ID, { type: 'income' })).rejects.toThrow(
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
      expect(transaction.update).not.toHaveBeenCalled();
    });

    it('category만 바꿔도 기존 type과 합쳐 검사한다', async () => {
      transaction.findFirst.mockResolvedValue(makeRow({ type: 'expense', category: 'FOOD' }));

      await expect(service.update(USER_ID, TX_ID, { category: 'SALARY' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('보낸 필드만 바꾸고 소유자 조건으로 수정한다', async () => {
      transaction.findFirst.mockResolvedValue(makeRow());
      transaction.update.mockResolvedValue(makeRow({ type: 'income', category: 'SALARY' }));

      const result = await service.update(USER_ID, TX_ID, {
        type: 'income',
        category: 'SALARY',
        date: '2026-12-01',
      });

      expect(transaction.update).toHaveBeenCalledWith({
        where: { id: TX_ID, userId: USER_ID },
        data: {
          type: 'income',
          category: 'SALARY',
          amount: undefined,
          memo: undefined,
          date: new Date('2026-12-01T00:00:00Z'),
        },
      });
      expect(result.category).toBe('SALARY');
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
      transaction.deleteMany.mockResolvedValue({ count: 1 });

      await service.remove(USER_ID, TX_ID);

      expect(transaction.deleteMany).toHaveBeenCalledWith({
        where: { id: TX_ID, userId: USER_ID },
      });
    });

    it('지운 것이 없으면 404', async () => {
      transaction.deleteMany.mockResolvedValue({ count: 0 });

      await expect(service.remove(USER_ID, TX_ID)).rejects.toThrow(MESSAGES.notFound);
    });
  });
});
