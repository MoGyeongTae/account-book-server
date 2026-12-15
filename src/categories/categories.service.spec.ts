import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CATEGORY_MESSAGES } from './categories.constants';
import { CategoriesService } from './categories.service';
import { CATEGORY_FIXTURES } from './category.fixtures';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const { FOOD, SHOPPING, SALARY } = CATEGORY_FIXTURES;

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError(code, { code, clientVersion: 'test' });

const withUsage = (category: object, usage = { t: 0, r: 0, i: 0 }) => ({
  ...category,
  _count: { transactions: usage.t, recurringRules: usage.r, installmentPlans: usage.i },
});

describe('CategoriesService', () => {
  let service: CategoriesService;
  let category: Record<
    'findMany' | 'findFirst' | 'create' | 'update' | 'count' | 'delete',
    jest.Mock
  >;
  let transaction: Record<'updateMany' | 'count', jest.Mock>;
  let recurringRule: Record<'updateMany' | 'count', jest.Mock>;
  let installmentPlan: Record<'updateMany' | 'count', jest.Mock>;
  let $queryRaw: jest.Mock;

  beforeEach(() => {
    category = {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
      delete: jest.fn(),
    };
    const usage = () => ({ updateMany: jest.fn(), count: jest.fn().mockResolvedValue(0) });
    transaction = usage();
    recurringRule = usage();
    installmentPlan = usage();
    $queryRaw = jest.fn().mockResolvedValue([]);
    const tx = { category, transaction, recurringRule, installmentPlan, $queryRaw };
    const $transaction = jest.fn((fn: (client: typeof tx) => unknown) => fn(tx));
    service = new CategoriesService({ ...tx, $transaction } as unknown as PrismaService);
  });

  describe('list', () => {
    it('유형별로 나누고 usageCount를 합쳐 준다', async () => {
      category.findMany.mockResolvedValue([
        withUsage(SALARY, { t: 2, r: 1, i: 0 }),
        withUsage(FOOD, { t: 3, r: 0, i: 1 }),
      ]);
      const result = await service.list(USER_ID);
      expect(category.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: USER_ID },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        }),
      );
      expect(result.income).toEqual([
        {
          id: SALARY.id,
          type: 'income',
          name: '급여',
          color: 'teal',
          sortOrder: 0,
          usageCount: { transactions: 2, recurringRules: 1, installments: 0, total: 3 },
        },
      ]);
      expect(result.expense[0].usageCount.total).toBe(4);
      expect(result.limits).toEqual({ min: 1, max: 10 });
      expect(result.colorPresets).toHaveLength(10);
    });
  });

  describe('create', () => {
    it('사용자 행을 잠그고, 맨 뒤 sortOrder와 안 쓴 색으로 만든다', async () => {
      category.findMany.mockResolvedValue([
        { color: 'coral', sortOrder: 0 },
        { color: 'amber', sortOrder: 7 },
      ]);
      category.create.mockResolvedValue(withUsage({ ...FOOD, name: '카페' }));
      await service.create(USER_ID, { type: 'expense', name: '카페' });
      expect($queryRaw).toHaveBeenCalledTimes(1);
      expect(category.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { userId: USER_ID, type: 'expense', name: '카페', color: 'steel', sortOrder: 8 },
        }),
      );
    });

    it('첫 카테고리는 sortOrder 0이고 색을 주면 그 색이다', async () => {
      category.create.mockResolvedValue(withUsage(FOOD));
      await service.create(USER_ID, { type: 'income', name: '배당', color: 'slate' });
      expect(category.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ color: 'slate', sortOrder: 0 }) as unknown,
        }),
      );
    });

    it('이미 10개면 400이고 만들지 않는다', async () => {
      category.findMany.mockResolvedValue(
        Array.from({ length: 10 }, (_, i) => ({ color: 'coral', sortOrder: i })),
      );
      await expect(service.create(USER_ID, { type: 'expense', name: 'x' })).rejects.toThrow(
        CATEGORY_MESSAGES.maxCount,
      );
      expect(category.create).not.toHaveBeenCalled();
    });

    it('이름이 겹쳐 P2002면 409', async () => {
      category.create.mockRejectedValue(prismaError('P2002'));
      await expect(service.create(USER_ID, { type: 'expense', name: '식비' })).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('update', () => {
    it('없거나 다른 사람의 카테고리면 404', async () => {
      category.findFirst.mockResolvedValue(null);
      await expect(service.update(USER_ID, FOOD.id, { name: 'x' })).rejects.toThrow(
        NotFoundException,
      );
      expect(category.update).not.toHaveBeenCalled();
    });

    it('보낸 필드만 소유자 조건으로 바꾸고, 이름이 겹치면 409', async () => {
      category.findFirst.mockResolvedValue(FOOD);
      category.update.mockResolvedValue(withUsage({ ...FOOD, color: 'rose' }));
      const result = await service.update(USER_ID, FOOD.id, { color: 'rose' });
      expect(category.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: FOOD.id, userId: USER_ID },
          data: { name: undefined, color: 'rose' },
        }),
      );
      expect(result.color).toBe('rose');

      category.update.mockRejectedValue(prismaError('P2002'));
      await expect(service.update(USER_ID, FOOD.id, { name: '교통' })).rejects.toThrow(
        CATEGORY_MESSAGES.duplicateName,
      );
    });
  });

  describe('reorder', () => {
    const ids = [FOOD.id, SHOPPING.id];

    it('id 집합이 같으면 순서대로 0부터 매긴다 (대문자 UUID도 같은 id)', async () => {
      category.findMany.mockResolvedValueOnce(ids.map((id) => ({ id })));
      await service.reorder(USER_ID, {
        type: 'expense',
        orderedIds: [SHOPPING.id.toUpperCase(), FOOD.id],
      });
      expect(category.update.mock.calls).toEqual([
        [{ where: { id: SHOPPING.id }, data: { sortOrder: 0 } }],
        [{ where: { id: FOOD.id }, data: { sortOrder: 1 } }],
      ]);
    });

    it.each([[[FOOD.id]], [[FOOD.id, FOOD.id]], [[FOOD.id, SALARY.id]], [[...ids, SALARY.id]]])(
      '%j는 400이고 바꾸지 않는다',
      async (orderedIds) => {
        category.findMany.mockResolvedValueOnce(ids.map((id) => ({ id })));
        await expect(service.reorder(USER_ID, { type: 'expense', orderedIds })).rejects.toThrow(
          CATEGORY_MESSAGES.orderedIdsMismatch,
        );
        expect(category.update).not.toHaveBeenCalled();
      },
    );
  });

  describe('remove', () => {
    beforeEach(() => {
      category.findFirst.mockResolvedValueOnce(FOOD);
      category.count.mockResolvedValue(5);
    });

    it('없거나 다른 사람의 카테고리면 404', async () => {
      category.findFirst.mockReset().mockResolvedValue(null);
      await expect(service.remove(USER_ID, FOOD.id)).rejects.toThrow(NotFoundException);
    });

    it('그 유형의 마지막 카테고리면 400', async () => {
      category.count.mockResolvedValue(1);
      await expect(service.remove(USER_ID, FOOD.id)).rejects.toThrow(CATEGORY_MESSAGES.lastOne);
      expect(category.delete).not.toHaveBeenCalled();
    });

    it('쓰는 항목이 있는데 대체 카테고리가 없으면 400', async () => {
      recurringRule.count.mockResolvedValue(1);
      await expect(service.remove(USER_ID, FOOD.id)).rejects.toThrow(
        CATEGORY_MESSAGES.replacementRequired,
      );
      expect(category.delete).not.toHaveBeenCalled();
    });

    it('쓰는 항목이 없으면 그냥 지운다', async () => {
      await service.remove(USER_ID, FOOD.id);
      expect(category.delete).toHaveBeenCalledWith({ where: { id: FOOD.id } });
      expect(transaction.updateMany).not.toHaveBeenCalled();
    });

    it.each([
      ['없는 id', null],
      ['자기 자신', { id: FOOD.id, type: 'expense' }],
      ['다른 유형', { id: SALARY.id, type: 'income' }],
    ])('대체 카테고리가 %s면 400', async (_, replacement) => {
      category.findFirst.mockResolvedValueOnce(replacement);
      await expect(service.remove(USER_ID, FOOD.id, SALARY.id)).rejects.toThrow(
        CATEGORY_MESSAGES.replacementInvalid,
      );
      expect(category.delete).not.toHaveBeenCalled();
    });

    it('대체 카테고리로 거래·반복·할부를 옮기고 지운다', async () => {
      category.findFirst.mockResolvedValueOnce({ id: SHOPPING.id, type: 'expense' });
      await service.remove(USER_ID, FOOD.id, SHOPPING.id);
      const move = {
        where: { userId: USER_ID, categoryId: FOOD.id },
        data: { categoryId: SHOPPING.id },
      };
      expect(transaction.updateMany).toHaveBeenCalledWith(move);
      expect(recurringRule.updateMany).toHaveBeenCalledWith(move);
      expect(installmentPlan.updateMany).toHaveBeenCalledWith(move);
      expect(category.findFirst).toHaveBeenLastCalledWith({
        where: { id: SHOPPING.id, userId: USER_ID },
        select: { id: true, type: true },
      });
      expect(category.delete).toHaveBeenCalledWith({ where: { id: FOOD.id } });
    });

    it('지우는 사이 새 항목이 생겨 FK에 걸리면(P2003) 409', async () => {
      category.delete.mockRejectedValue(prismaError('P2003'));
      await expect(service.remove(USER_ID, FOOD.id)).rejects.toThrow(ConflictException);
    });

    it('다른 에러는 그대로 던진다', async () => {
      category.delete.mockRejectedValue(new BadRequestException('x'));
      await expect(service.remove(USER_ID, FOOD.id)).rejects.toThrow('x');
    });
  });
});
