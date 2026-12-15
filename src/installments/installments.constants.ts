import { AMOUNT_MAX, AMOUNT_MIN } from '../transactions/transactions.constants';

/** 할부 개월 수 범위. DB CHECK 제약(installment_plans_total_months_range)과 같아야 합니다. */
export const INSTALLMENT_MONTHS_MIN = 2;
export const INSTALLMENT_MONTHS_MAX = 36;

/** 총액 범위. DB CHECK 제약(installment_plans_total_amount_range)과 같아야 합니다. */
export const INSTALLMENT_AMOUNT_MIN = AMOUNT_MIN;
export const INSTALLMENT_AMOUNT_MAX = AMOUNT_MAX;

/** GET /api/installments timeline의 개월 수 (today가 속한 달부터) */
export const INSTALLMENT_TIMELINE_MONTHS = 6;

export const INSTALLMENT_MESSAGES = {
  id: 'id는 UUID 형식이어야 합니다.',
  notFound: '할부 내역을 찾을 수 없습니다.',
  category: '할부는 지출 카테고리만 쓸 수 있습니다.',
  totalAmountInt: '총액은 정수여야 합니다.',
  totalAmountMin: `총액은 ${INSTALLMENT_AMOUNT_MIN.toLocaleString('ko-KR')}원 이상이어야 합니다.`,
  totalAmountMax: `총액은 ${INSTALLMENT_AMOUNT_MAX.toLocaleString('ko-KR')}원 이하여야 합니다.`,
  totalAmountBelowMonths: '총액은 할부 개월 수 이상이어야 합니다(회차마다 1원 이상).',
  totalMonths: `할부 개월 수는 ${INSTALLMENT_MONTHS_MIN} ~ ${INSTALLMENT_MONTHS_MAX} 사이의 정수여야 합니다.`,
  startDate: '시작일은 YYYY-MM-DD 형식의 올바른 날짜여야 합니다.',
  date: '결제일은 YYYY-MM-DD 형식의 올바른 날짜여야 합니다.',
  today: 'today는 YYYY-MM-DD 형식의 올바른 날짜여야 합니다.',
  count: '선결제할 회차 수는 1 이상의 정수여야 합니다.',
  nothingToPrepay: '선결제할 남은 회차가 없습니다.',
  countExceedsRemaining: '남은 회차 수보다 많이 선결제할 수 없습니다.',
  prepayAmountMax: `선결제 금액 합계는 ${INSTALLMENT_AMOUNT_MAX.toLocaleString('ko-KR')}원 이하여야 합니다.`,
} as const;
