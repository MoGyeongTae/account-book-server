import { BUDGET_CYCLE_START_DAY_MAX, BUDGET_CYCLE_START_DAY_MIN } from '../common/date-only';

/** 예산 금액(원) 범위. DB CHECK 제약(monthly_budgets_amount_range)과 같아야 합니다. */
export const BUDGET_AMOUNT_MIN = 1;
export const BUDGET_AMOUNT_MAX = 1_000_000_000;

export const BUDGET_MESSAGES = {
  month: '월은 YYYY-MM 형식이어야 합니다.',
  amountInt: '예산은 정수 또는 null이어야 합니다.',
  amountMin: `예산은 ${BUDGET_AMOUNT_MIN.toLocaleString('ko-KR')}원 이상이어야 합니다.`,
  amountMax: `예산은 ${BUDGET_AMOUNT_MAX.toLocaleString('ko-KR')}원 이하여야 합니다.`,
  cycleStartDay: `예산 시작일은 ${BUDGET_CYCLE_START_DAY_MIN} ~ ${BUDGET_CYCLE_START_DAY_MAX} 사이의 정수여야 합니다.`,
} as const;
