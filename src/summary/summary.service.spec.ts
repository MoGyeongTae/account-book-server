import { PrismaService } from '../prisma/prisma.service';
import { SummaryService } from './summary.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const day = (value: string) => new Date(`${value}T00:00:00Z`);

describe('SummaryService', () => {
  let service: SummaryService;
  let groupBy: jest.Mock;

  beforeEach(() => {
    groupBy = jest.fn();
    service = new SummaryService({ transaction: { groupBy } } as unknown as PrismaService);
  });

  it('그 달 범위로 type·category, date·type 두 번 집계한다', async () => {
    groupBy.mockResolvedValue([]);

    await service.monthly(USER_ID, '2024-02');

    const where = { userId: USER_ID, date: { gte: day('2024-02-01'), lte: day('2024-02-29') } };
    expect(groupBy).toHaveBeenCalledWith({
      by: ['type', 'category'],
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
    });
  });

  it('집계 결과를 합계와 정렬된 목록으로 바꾼다', async () => {
    groupBy
      .mockResolvedValueOnce([
        { type: 'expense', category: 'FOOD', _sum: { amount: 30000 } },
        { type: 'expense', category: 'MEDICAL', _sum: { amount: 50000 } },
        { type: 'income', category: 'SALARY', _sum: { amount: 100000 } },
        { type: 'expense', category: 'TRANSPORT', _sum: { amount: 30000 } },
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
        { type: 'income', category: 'SALARY', total: 100000 },
        { type: 'expense', category: 'MEDICAL', total: 50000 },
        { type: 'expense', category: 'FOOD', total: 30000 },
        { type: 'expense', category: 'TRANSPORT', total: 30000 },
      ],
      byDate: [
        { date: '2026-12-01', income: 100000, expense: 30000 },
        { date: '2026-12-10', income: 0, expense: 80000 },
      ],
    });
  });
});
