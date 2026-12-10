import { TransactionCategory, TransactionType } from '@prisma/client';
import {
  ALL_CATEGORIES,
  CATEGORIES_BY_TYPE,
  CATEGORY_LABELS,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  isCategoryOfType,
} from './categories.constants';

/** 프론트 account-book app/_constants/categories.ts 그대로입니다. 바뀌면 양쪽을 함께 고치세요. */
const FRONTEND_INCOME = {
  SALARY: '급여',
  SIDE_INCOME: '부수입',
  INTEREST: '이자',
  ALLOWANCE: '용돈',
  REFUND: '환불',
};
const FRONTEND_EXPENSE = {
  FOOD: '식비',
  TRANSPORT: '교통',
  SHOPPING: '쇼핑',
  SUBSCRIPTION: '구독',
  MEDICAL: '의료',
};

const labelsOf = (codes: readonly TransactionCategory[]) =>
  Object.fromEntries(codes.map((code) => [code, CATEGORY_LABELS[code]]));

describe('categories.constants', () => {
  it('수입 카테고리 코드·라벨·순서가 프론트와 같다', () => {
    expect(labelsOf(INCOME_CATEGORIES)).toEqual(FRONTEND_INCOME);
    expect([...INCOME_CATEGORIES]).toEqual(Object.keys(FRONTEND_INCOME));
  });

  it('지출 카테고리 코드·라벨·순서가 프론트와 같다', () => {
    expect(labelsOf(EXPENSE_CATEGORIES)).toEqual(FRONTEND_EXPENSE);
    expect([...EXPENSE_CATEGORIES]).toEqual(Object.keys(FRONTEND_EXPENSE));
  });

  it('DB enum의 카테고리는 수입·지출 목록을 합친 것과 정확히 같다', () => {
    expect([...ALL_CATEGORIES].sort()).toEqual(
      [...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES].sort(),
    );
  });

  it('type은 income, expense 두 가지다', () => {
    expect(Object.keys(CATEGORIES_BY_TYPE).sort()).toEqual(['expense', 'income']);
  });

  it.each([
    [TransactionType.income, TransactionCategory.SALARY, true],
    [TransactionType.income, TransactionCategory.FOOD, false],
    [TransactionType.expense, TransactionCategory.FOOD, true],
    [TransactionType.expense, TransactionCategory.REFUND, false],
  ])('isCategoryOfType(%s, %s) = %s', (type, category, expected) => {
    expect(isCategoryOfType(type, category)).toBe(expected);
  });
});
