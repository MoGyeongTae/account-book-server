import { BadRequestException } from '@nestjs/common';
import { toIdListQuery } from './dto/search-transactions-query.dto';
import {
  compareSearchOrder,
  matchesMemo,
  resolveSearchRange,
  storedKindWhere,
  summarizeSearch,
} from './transaction-search';
import { MESSAGES } from './transactions.constants';

describe('resolveSearchRange', () => {
  it('양 끝을 포함해 732일까지 받는다', () => {
    expect(() => resolveSearchRange('2026-01-01', '2026-01-01')).not.toThrow();
    // 2024(366일) + 2025(365일) + 1일 = 732일
    expect(() => resolveSearchRange('2024-01-01', '2026-01-01')).not.toThrow();
    expect(() => resolveSearchRange('2024-01-01', '2026-01-02')).toThrow(
      MESSAGES.searchRangeTooLong,
    );
  });

  it('from > to면 400', () => {
    expect(() => resolveSearchRange('2026-01-02', '2026-01-01')).toThrow(BadRequestException);
    expect(() => resolveSearchRange('2026-01-02', '2026-01-01')).toThrow(MESSAGES.rangeOrder);
  });
});

describe('matchesMemo', () => {
  it('대소문자를 무시하고 부분 일치한다', () => {
    expect(matchesMemo('Starbucks 강남점', 'BUCKS 강')).toBe(true);
    expect(matchesMemo('점심', '저녁')).toBe(false);
  });

  it('q가 비어 있거나 공백이면 조건이 없다', () => {
    expect(matchesMemo('', undefined)).toBe(true);
    expect(matchesMemo(null, '  ')).toBe(true);
  });

  it('메모가 null이거나 비어 있으면 일치하지 않는다', () => {
    expect(matchesMemo(null, 'a')).toBe(false);
    expect(matchesMemo('', 'a')).toBe(false);
  });

  it.each(['%', '_', '\\'])('%s는 글자 그대로 찾는다', (char) => {
    expect(matchesMemo(`a${char}b`, char)).toBe(true);
    expect(matchesMemo('axb', char)).toBe(false);
    expect(matchesMemo('axb', `a${char}b`)).toBe(false);
  });
});

describe('storedKindWhere', () => {
  it('정기는 수정해서 저장한 발생분, 일반은 정기도 할부도 아닌 내역이다', () => {
    expect(storedKindWhere('recurring')).toEqual({
      installmentPlanId: null,
      recurringRuleId: { not: null },
    });
    expect(storedKindWhere('single')).toEqual({ installmentPlanId: null, recurringRuleId: null });
    expect(storedKindWhere('installment')).toEqual({ installmentPlanId: { not: null } });
    expect(storedKindWhere(undefined)).toEqual({});
  });
});

describe('compareSearchOrder', () => {
  const items = [
    { id: 'b', date: '2026-01-02', amount: 10 },
    { id: 'recurring:r:2026-01', date: '2026-01-02', amount: 10 },
    { id: 'a', date: '2026-01-02', amount: 10 },
    { id: 'c', date: '2026-01-01', amount: 10 },
    { id: 'd', date: '2026-01-03', amount: 5 },
  ];
  const ids = (sort: Parameters<typeof compareSearchOrder>[0], source = items) =>
    [...source].sort(compareSearchOrder(sort)).map((item) => item.id);

  it('정렬 기준, 날짜, id 순서로 비교하고 asc는 desc의 역순이다', () => {
    const r = 'recurring:r:2026-01';
    expect(ids('date_desc')).toEqual(['d', r, 'b', 'a', 'c']);
    expect(ids('date_asc')).toEqual(['c', 'a', 'b', r, 'd']);
    expect(ids('amount_desc')).toEqual([r, 'b', 'a', 'c', 'd']);
    expect(ids('amount_asc')).toEqual(['d', 'c', 'a', 'b', r]);
  });

  it('입력 순서와 관계없이 결과가 같다', () => {
    for (const sort of ['date_desc', 'date_asc', 'amount_desc', 'amount_asc'] as const) {
      expect(ids(sort, [...items].reverse())).toEqual(ids(sort));
    }
  });
});

describe('summarizeSearch', () => {
  it('유형별 합계와 개수를 계산한다', () => {
    expect(
      summarizeSearch([
        { type: 'expense', amount: 100 },
        { type: 'expense', amount: 50 },
        { type: 'income', amount: 70 },
      ]),
    ).toEqual({ expense: 150, income: 70, balance: -80, expenseCount: 2, incomeCount: 1 });
  });

  it('항목이 없으면 모두 0이다', () => {
    expect(summarizeSearch([])).toEqual({
      expense: 0,
      income: 0,
      balance: 0,
      expenseCount: 0,
      incomeCount: 0,
    });
  });
});

describe('toIdListQuery', () => {
  it('쉼표와 반복 파라미터를 펴고 소문자로 맞춘다', () => {
    expect(toIdListQuery({ value: 'A, b' })).toEqual(['a', 'b']);
    expect(toIdListQuery({ value: ['a', 'b,c'] })).toEqual(['a', 'b', 'c']);
  });

  it('빈 항목은 남겨 검증에서 걸리게 한다', () => {
    expect(toIdListQuery({ value: '' })).toEqual(['']);
    expect(toIdListQuery({ value: 'a,' })).toEqual(['a', '']);
  });
});
