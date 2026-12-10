import { TransactionCategory, TransactionType } from '@prisma/client';

/**
 * 카테고리 코드와 한국어 라벨의 단일 출처입니다.
 * 프론트 account-book의 app/_constants/categories.ts와 코드·라벨·순서가 같아야 합니다.
 * DTO 검증, /api/categories 응답, 테스트가 모두 이 값을 씁니다.
 */
export const INCOME_CATEGORIES = [
  TransactionCategory.SALARY,
  TransactionCategory.SIDE_INCOME,
  TransactionCategory.INTEREST,
  TransactionCategory.ALLOWANCE,
  TransactionCategory.REFUND,
] as const;

export const EXPENSE_CATEGORIES = [
  TransactionCategory.FOOD,
  TransactionCategory.TRANSPORT,
  TransactionCategory.SHOPPING,
  TransactionCategory.SUBSCRIPTION,
  TransactionCategory.MEDICAL,
] as const;

export type IncomeCategory = (typeof INCOME_CATEGORIES)[number];
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const CATEGORIES_BY_TYPE: Readonly<Record<TransactionType, readonly TransactionCategory[]>> =
  {
    [TransactionType.income]: INCOME_CATEGORIES,
    [TransactionType.expense]: EXPENSE_CATEGORIES,
  };

/** 키를 빠뜨리면 컴파일 에러가 나도록 Record로 둡니다. */
export const CATEGORY_LABELS: Readonly<Record<TransactionCategory, string>> = {
  SALARY: '급여',
  SIDE_INCOME: '부수입',
  INTEREST: '이자',
  ALLOWANCE: '용돈',
  REFUND: '환불',
  FOOD: '식비',
  TRANSPORT: '교통',
  SHOPPING: '쇼핑',
  SUBSCRIPTION: '구독',
  MEDICAL: '의료',
};

export const TRANSACTION_TYPES = Object.values(TransactionType);
export const ALL_CATEGORIES = Object.values(TransactionCategory);

export function isCategoryOfType(type: TransactionType, category: TransactionCategory): boolean {
  return CATEGORIES_BY_TYPE[type].includes(category);
}

export const CATEGORY_TYPE_MISMATCH_MESSAGE = '거래 유형에 맞지 않는 카테고리입니다.';
