import {
  addMonths,
  addOneYear,
  clampDayOfMonth,
  currentMonthInSeoul,
  formatDateOnly,
  monthsBetween,
  parseDateOnly,
  parseMonth,
  resolveBudgetPeriod,
  todayInSeoul,
} from './date-only';

describe('parseDateOnly / formatDateOnly', () => {
  it.each(['2026-01-01', '2026-12-31', '2024-02-29', '0001-01-01', '0099-06-15', '9999-12-31'])(
    '%s는 UTC 자정으로 바뀌고 그대로 되돌아온다',
    (input) => {
      const date = parseDateOnly(input);
      expect(date).not.toBeNull();
      expect(date!.getUTCHours()).toBe(0);
      expect(formatDateOnly(date!)).toBe(input);
    },
  );

  it('UTC 자정 Date를 만든다', () => {
    expect(parseDateOnly('2026-03-01')!.toISOString()).toBe('2026-03-01T00:00:00.000Z');
  });

  it.each([
    '',
    '2026-1-01',
    '2026-01-1',
    '20260101',
    '2026/01/01',
    '2026-01-01T00:00:00Z',
    ' 2026-01-01',
    '2026-00-10',
    '2026-13-01',
    '2026-02-29',
    '2026-02-30',
    '2026-04-31',
    '2026-01-00',
    '0000-01-01',
  ])('"%s"는 null', (input) => {
    expect(parseDateOnly(input)).toBeNull();
  });
});

describe('parseMonth', () => {
  it.each([
    ['2026-01', '2026-01-01', '2026-01-31'],
    ['2026-02', '2026-02-01', '2026-02-28'],
    ['2024-02', '2024-02-01', '2024-02-29'],
    ['2026-04', '2026-04-01', '2026-04-30'],
    ['2026-12', '2026-12-01', '2026-12-31'],
  ])('%s → %s ~ %s', (input, start, end) => {
    const range = parseMonth(input);
    expect(range && formatDateOnly(range.start)).toBe(start);
    expect(range && formatDateOnly(range.end)).toBe(end);
  });

  it.each(['', '2026-1', '2026-00', '2026-13', '2026-01-01', '202601', '0000-01'])(
    '"%s"는 null',
    (input) => {
      expect(parseMonth(input)).toBeNull();
    },
  );
});

describe('addOneYear', () => {
  it.each([
    ['2026-01-01', '2027-01-01'],
    ['2024-02-29', '2025-03-01'],
  ])('%s → %s', (input, expected) => {
    expect(formatDateOnly(addOneYear(parseDateOnly(input)!))).toBe(expected);
  });
});

describe('resolveBudgetPeriod', () => {
  it.each([
    // 시작일 1: 그 달 1일 ~ 말일
    ['2026-12', 1, '2026-12-01', '2026-12-31'],
    ['2026-01', 1, '2026-01-01', '2026-01-31'],
    ['2026-04', 1, '2026-04-01', '2026-04-30'],
    ['2026-02', 1, '2026-02-01', '2026-02-28'],
    ['2028-02', 1, '2028-02-01', '2028-02-29'],
    // 시작일 25: 전달 25일 ~ 그 달 24일
    ['2026-12', 25, '2026-11-25', '2026-12-24'],
    ['2026-01', 25, '2025-12-25', '2026-01-24'],
    ['2026-03', 25, '2026-02-25', '2026-03-24'],
    // 시작일 2: 전달 2일 ~ 그 달 1일
    ['2026-12', 2, '2026-11-02', '2026-12-01'],
    ['2026-01', 2, '2025-12-02', '2026-01-01'],
    ['2026-03', 2, '2026-02-02', '2026-03-01'],
    // 시작일 28: 전달 28일 ~ 그 달 27일 (윤년/평년 3월)
    ['2026-12', 28, '2026-11-28', '2026-12-27'],
    ['2026-01', 28, '2025-12-28', '2026-01-27'],
    ['2028-03', 28, '2028-02-28', '2028-03-27'],
    ['2027-03', 28, '2027-02-28', '2027-03-27'],
    ['2028-02', 28, '2028-01-28', '2028-02-27'],
  ])('%s, 시작일 %i → %s ~ %s', (month, startDay, from, to) => {
    expect(resolveBudgetPeriod(month, startDay)).toEqual({ from, to });
  });

  it('시작일 1은 parseMonth와 같은 범위다', () => {
    const range = parseMonth('2024-02')!;
    expect(resolveBudgetPeriod('2024-02', 1)).toEqual({
      from: formatDateOnly(range.start),
      to: formatDateOnly(range.end),
    });
  });

  it('2 ~ 28이면 연속한 두 예산 월이 빈틈과 겹침 없이 이어진다', () => {
    for (let startDay = 2; startDay <= 28; startDay++) {
      for (const [prev, next] of [
        ['2027-12', '2028-01'],
        ['2028-01', '2028-02'],
        ['2028-02', '2028-03'],
        ['2027-02', '2027-03'],
      ]) {
        const prevTo = parseDateOnly(resolveBudgetPeriod(prev, startDay).to)!;
        const nextFrom = parseDateOnly(resolveBudgetPeriod(next, startDay).from)!;
        expect(nextFrom.getTime() - prevTo.getTime()).toBe(24 * 60 * 60 * 1000);
      }
    }
  });

  it.each([0, 29, 31, -1, 1.5, NaN])('시작일 %p는 RangeError', (startDay) => {
    expect(() => resolveBudgetPeriod('2026-12', startDay)).toThrow(RangeError);
  });

  it.each(['2026-13', '2026-1', '2026-12-01', ''])('month %p는 RangeError', (month) => {
    expect(() => resolveBudgetPeriod(month, 1)).toThrow(RangeError);
  });
});

describe('clampDayOfMonth', () => {
  it.each([
    ['2026-02', 31, '2026-02-28'],
    ['2026-02', 29, '2026-02-28'],
    ['2024-02', 31, '2024-02-29'],
    ['2024-02', 29, '2024-02-29'],
    ['2026-04', 31, '2026-04-30'],
    ['2026-04', 30, '2026-04-30'],
    ['2026-01', 31, '2026-01-31'],
    ['2026-12', 1, '2026-12-01'],
    ['2026-12', 10, '2026-12-10'],
  ])('%s의 %i일 → %s (말일보다 크면 말일)', (month, day, expected) => {
    expect(clampDayOfMonth(month, day)).toBe(expected);
  });

  it('월 형식이 틀리면 RangeError', () => {
    expect(() => clampDayOfMonth('2026-13', 1)).toThrow(RangeError);
  });
});

describe('monthsBetween', () => {
  it('양 끝을 포함하고 해를 넘긴다', () => {
    expect(monthsBetween('2026-11', '2027-02')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
  });

  it('같은 달이면 하나, from > to면 빈 배열', () => {
    expect(monthsBetween('2026-12', '2026-12')).toEqual(['2026-12']);
    expect(monthsBetween('2026-12', '2026-11')).toEqual([]);
  });
});

describe('todayInSeoul / currentMonthInSeoul', () => {
  it('UTC 15시부터는 한국 날짜로 다음 날이다', () => {
    expect(todayInSeoul(new Date('2026-12-31T14:59:59Z'))).toBe('2026-12-31');
    expect(todayInSeoul(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
    expect(currentMonthInSeoul(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01');
  });
});

describe('addMonths', () => {
  it.each([
    ['2026-12', -5, '2026-07'],
    ['2026-02', -5, '2025-09'],
    ['2026-12', -11, '2026-01'],
    ['2026-01', -1, '2025-12'],
    ['2026-12', 1, '2027-01'],
    ['2026-12', 0, '2026-12'],
  ])('%s %i → %s', (month, delta, expected) => {
    expect(addMonths(month, delta)).toBe(expected);
  });

  it('형식이 틀리거나 1년 1월보다 앞이면 null', () => {
    expect(addMonths('2026-13', -1)).toBeNull();
    expect(addMonths('0001-03', -2)).toBe('0001-01');
    expect(addMonths('0001-03', -3)).toBeNull();
  });
});
