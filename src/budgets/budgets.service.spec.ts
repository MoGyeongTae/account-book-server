import { PrismaService } from '../prisma/prisma.service';
import { BudgetsService } from './budgets.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('BudgetsService', () => {
  let service: BudgetsService;
  let findFirst: jest.Mock;
  let upsert: jest.Mock;
  let deleteMany: jest.Mock;

  beforeEach(() => {
    findFirst = jest.fn();
    upsert = jest.fn().mockResolvedValue({});
    deleteMany = jest.fn().mockResolvedValue({ count: 0 });
    service = new BudgetsService({
      monthlyBudget: { findFirst, upsert, deleteMany },
    } as unknown as PrismaService);
  });

  describe('get', () => {
    it('그 달 이하에서 가장 최근 기록 하나를 내 것만 찾는다', async () => {
      findFirst.mockResolvedValue(null);

      await service.get(USER_ID, '2026-12');

      expect(findFirst).toHaveBeenCalledWith({
        where: { userId: USER_ID, month: { lte: '2026-12' } },
        orderBy: { month: 'desc' },
        select: { month: true, amount: true },
      });
    });

    it('기록이 없으면 예산 없음', async () => {
      findFirst.mockResolvedValue(null);

      await expect(service.get(USER_ID, '2026-12')).resolves.toEqual({
        month: '2026-12',
        amount: null,
        isInherited: false,
        sourceMonth: null,
      });
    });

    it('가장 최근 기록이 해제(null)면 예산 없음', async () => {
      findFirst.mockResolvedValue({ month: '2026-10', amount: null });

      await expect(service.get(USER_ID, '2026-12')).resolves.toEqual({
        month: '2026-12',
        amount: null,
        isInherited: false,
        sourceMonth: null,
      });
    });

    it('그 달 기록이 있으면 이어받지 않은 값', async () => {
      findFirst.mockResolvedValue({ month: '2026-12', amount: 500000 });

      await expect(service.get(USER_ID, '2026-12')).resolves.toEqual({
        month: '2026-12',
        amount: 500000,
        isInherited: false,
        sourceMonth: '2026-12',
      });
    });

    it('이전 달 기록이면 이어받은 값', async () => {
      findFirst.mockResolvedValue({ month: '2025-11', amount: 300000 });

      await expect(service.get(USER_ID, '2026-02')).resolves.toEqual({
        month: '2026-02',
        amount: 300000,
        isInherited: true,
        sourceMonth: '2025-11',
      });
    });
  });

  describe('set', () => {
    it('(userId, month)로 upsert하고 그 달 값을 돌려준다', async () => {
      await expect(service.set(USER_ID, '2026-12', 500000)).resolves.toEqual({
        month: '2026-12',
        amount: 500000,
        isInherited: false,
        sourceMonth: '2026-12',
      });
      expect(upsert).toHaveBeenCalledWith({
        where: { userId_month: { userId: USER_ID, month: '2026-12' } },
        create: { userId: USER_ID, month: '2026-12', amount: 500000 },
        update: { amount: 500000 },
      });
    });

    it('null이면 해제 기록을 남기고 sourceMonth도 null', async () => {
      await expect(service.set(USER_ID, '2026-12', null)).resolves.toEqual({
        month: '2026-12',
        amount: null,
        isInherited: false,
        sourceMonth: null,
      });
      expect(upsert).toHaveBeenCalledWith(
        expect.objectContaining({ create: { userId: USER_ID, month: '2026-12', amount: null } }),
      );
    });
  });

  describe('remove', () => {
    it('내 그 달 기록만 지우고, 없어도 에러가 아니다', async () => {
      await expect(service.remove(USER_ID, '2026-12')).resolves.toBeUndefined();
      expect(deleteMany).toHaveBeenCalledWith({ where: { userId: USER_ID, month: '2026-12' } });
    });
  });
});
