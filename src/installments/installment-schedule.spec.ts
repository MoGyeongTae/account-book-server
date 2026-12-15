import {
  computeProgress,
  coveredCount,
  InstallmentRow,
  installmentDates,
  splitInstallmentAmounts,
  timelineMonths,
} from './installment-schedule';

const day = (value: string) => new Date(`${value}T00:00:00Z`);

function row(index: number, date: string, amount: number, extra: Partial<InstallmentRow> = {}) {
  return {
    id: `row-${index}`,
    date: day(date),
    amount,
    installmentIndex: index,
    installmentEndIndex: null,
    isPrepaid: false,
    ...extra,
  };
}

describe('splitInstallmentAmounts', () => {
  it('나누어떨어지면 모든 회차가 같다', () => {
    expect(splitInstallmentAmounts(1_200_000, 12)).toEqual(Array(12).fill(100_000));
  });

  it('나머지는 1회차에 더한다', () => {
    expect(splitInstallmentAmounts(100_000, 3)).toEqual([33_334, 33_333, 33_333]);
    expect(splitInstallmentAmounts(10, 4)).toEqual([4, 2, 2, 2]);
  });

  it('총액이 개월 수와 같으면 회차마다 1원이다', () => {
    expect(splitInstallmentAmounts(36, 36)).toEqual(Array(36).fill(1));
  });

  it('합계는 항상 총액이다', () => {
    for (const [total, months] of [
      [1_000_000_000, 36],
      [999_999_999, 7],
      [2, 2],
    ]) {
      const amounts = splitInstallmentAmounts(total, months);
      expect(amounts).toHaveLength(months);
      expect(amounts.reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
});

describe('installmentDates', () => {
  it('매달 같은 날이다', () => {
    expect(installmentDates('2026-12-15', 3)).toEqual(['2026-12-15', '2027-01-15', '2027-02-15']);
  });

  it('그 달에 없는 날이면 말일로 당기고, 다음 달은 원래 날로 돌아온다', () => {
    expect(installmentDates('2026-01-31', 4)).toEqual([
      '2026-01-31',
      '2026-02-28',
      '2026-03-31',
      '2026-04-30',
    ]);
    expect(installmentDates('2027-12-29', 3)).toEqual(['2027-12-29', '2028-01-29', '2028-02-29']);
  });

  it('36개월이면 3년에 걸친다', () => {
    const dates = installmentDates('2026-12-01', 36);
    expect(dates[0]).toBe('2026-12-01');
    expect(dates[35]).toBe('2029-11-01');
  });
});

describe('coveredCount', () => {
  it('한 회차는 1, 합친 내역은 끝 - 시작 + 1', () => {
    expect(coveredCount(row(2, '2026-12-01', 1))).toBe(1);
    expect(coveredCount(row(2, '2026-12-01', 1, { installmentEndIndex: 5 }))).toBe(4);
  });
});

describe('computeProgress', () => {
  const rows = [row(1, '2026-11-15', 34), row(2, '2026-12-15', 33), row(3, '2027-01-15', 33)];

  it('today 이전(포함)은 낸 회차, 뒤는 남은 회차다', () => {
    expect(computeProgress(rows, null, '2026-12-15')).toEqual({
      paidCount: 2,
      paidAmount: 67,
      remainingCount: 1,
      remainingAmount: 33,
      status: 'active',
      unpaidInstallments: [{ id: 'row-3', index: 3, date: '2027-01-15', amount: 33 }],
      nextPayment: { id: 'row-3', index: 3, date: '2027-01-15', amount: 33 },
      endDate: '2027-01-15',
    });
  });

  it('선결제한 회차는 날짜가 미래여도 낸 회차다', () => {
    const prepaid = [
      row(1, '2026-11-15', 34),
      row(2, '2026-11-20', 66, { installmentEndIndex: 3, isPrepaid: true }),
    ];
    const result = computeProgress(prepaid, new Date(), '2026-11-20');
    expect(result).toMatchObject({
      paidCount: 3,
      remainingCount: 0,
      remainingAmount: 0,
      status: 'settled',
      nextPayment: null,
      endDate: '2026-11-20',
    });

    const future = [row(1, '2027-05-01', 10, { isPrepaid: true }), row(2, '2027-06-01', 10)];
    expect(computeProgress(future, null, '2026-12-01')).toMatchObject({
      paidCount: 1,
      remainingCount: 1,
      status: 'active',
    });
  });

  it('남은 회차가 없고 settledAt이 없으면 matured', () => {
    expect(computeProgress(rows, null, '2027-01-15').status).toBe('matured');
  });

  it('내역이 없으면 endDate는 null이고 matured', () => {
    expect(computeProgress([], null, '2026-12-01')).toMatchObject({
      endDate: null,
      status: 'matured',
      paidCount: 0,
      remainingCount: 0,
    });
  });

  it('남은 회차는 회차 오름차순이다', () => {
    const shuffled = [row(3, '2027-02-01', 1), row(2, '2027-01-01', 1)];
    expect(
      computeProgress(shuffled, null, '2026-12-01').unpaidInstallments.map((p) => p.index),
    ).toEqual([2, 3]);
  });
});

describe('timelineMonths', () => {
  it('today가 속한 달부터 연도를 넘어 이어진다', () => {
    expect(timelineMonths('2026-10-31', 6)).toEqual([
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-03',
    ]);
  });
});
