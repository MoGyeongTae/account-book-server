import { carryOverBudgets } from './budget-carry-over';

const MONTHS = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];

describe('carryOverBudgets', () => {
  it('기록이 없으면 모두 null', () => {
    expect(carryOverBudgets(MONTHS, null, [])).toEqual([null, null, null, null, null, null]);
  });

  it('앞선 기록을 이어받고, 그 달 기록이 있으면 바꾸고, null 기록부터는 해제된다', () => {
    expect(
      carryOverBudgets(MONTHS, { month: '2026-03', amount: 500_000 }, [
        { month: '2026-09', amount: 600_000 },
        { month: '2026-11', amount: null },
      ]),
    ).toEqual([500_000, 500_000, 600_000, 600_000, null, null]);
  });

  it('해제된 앞선 기록은 이어받지 않고, 범위 안에서 다시 정하면 그 달부터 생긴다', () => {
    expect(
      carryOverBudgets(MONTHS, { month: '2026-01', amount: null }, [
        { month: '2026-10', amount: 300_000 },
      ]),
    ).toEqual([null, null, null, 300_000, 300_000, 300_000]);
  });

  it('records 순서와 관계없다', () => {
    expect(
      carryOverBudgets(MONTHS, null, [
        { month: '2026-12', amount: 2 },
        { month: '2026-08', amount: 1 },
      ]),
    ).toEqual([null, 1, 1, 1, 1, 2]);
  });
});
