import { addOneYear, formatDateOnly, parseDateOnly, parseMonth } from './date-only';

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
