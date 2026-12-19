import { TREND_MONTHS_MAX, TREND_MONTHS_MIN } from '../summary/summary.constants';

/** 금액(원) 범위. DB CHECK 제약(transactions_amount_range)과 같아야 합니다. */
export const AMOUNT_MIN = 1;
export const AMOUNT_MAX = 1_000_000_000;

/** 메모 최대 길이. DB 컬럼 VARCHAR(200)과 같아야 합니다. */
export const MEMO_MAX_LENGTH = 200;

/** 검색(GET /api/transactions/search) 제한과 선택지 */
export const SEARCH_RANGE_MAX_DAYS = 732;
export const SEARCH_Q_MAX_LENGTH = 100;
export const SEARCH_CATEGORY_IDS_MAX = 20;
export const SEARCH_LIMIT_DEFAULT = 50;
export const SEARCH_LIMIT_MAX = 100;

export const SEARCH_KINDS = ['single', 'recurring', 'installment'] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export const SEARCH_SORTS = ['date_desc', 'date_asc', 'amount_desc', 'amount_asc'] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

export const MESSAGES = {
  type: "거래 유형은 'income' 또는 'expense'여야 합니다.",
  categoryId: 'categoryId는 UUID 형식이어야 합니다.',
  date: '날짜는 YYYY-MM-DD 형식의 올바른 날짜여야 합니다.',
  month: '월은 YYYY-MM 형식이어야 합니다.',
  amountInt: '금액은 정수여야 합니다.',
  amountMin: `금액은 ${AMOUNT_MIN.toLocaleString('ko-KR')}원 이상이어야 합니다.`,
  amountMax: `금액은 ${AMOUNT_MAX.toLocaleString('ko-KR')}원 이하여야 합니다.`,
  memoString: '메모는 문자열이어야 합니다.',
  memoMax: `메모는 ${MEMO_MAX_LENGTH}자 이하여야 합니다.`,
  id: 'id는 UUID 형식이어야 합니다.',
  notFound: '거래 내역을 찾을 수 없습니다.',
  rangeRequired: 'month 또는 from과 to를 함께 지정해 주세요.',
  rangeConflict: 'month와 from/to는 함께 쓸 수 없습니다.',
  rangeOrder: 'from은 to보다 늦을 수 없습니다.',
  rangeTooLong: '조회 기간은 최대 1년입니다.',
  includeUpcoming: 'includeUpcoming은 true 또는 false여야 합니다.',
  includeRecurringExpense: 'includeRecurringExpense는 true 또는 false여야 합니다.',
  includeRecurringIncome: 'includeRecurringIncome은 true 또는 false여야 합니다.',
  months: `months는 ${TREND_MONTHS_MIN} ~ ${TREND_MONTHS_MAX} 사이의 정수여야 합니다.`,
  today: 'today는 YYYY-MM-DD 형식의 올바른 날짜여야 합니다.',
  installmentType: '할부 회차 내역은 지출(expense)만 가능합니다. 수입으로 바꿀 수 없습니다.',
  searchFrom: 'from은 필수이고 YYYY-MM-DD 형식의 올바른 날짜여야 합니다.',
  searchTo: 'to는 필수이고 YYYY-MM-DD 형식의 올바른 날짜여야 합니다.',
  searchRangeTooLong: `검색 기간은 최대 ${SEARCH_RANGE_MAX_DAYS}일입니다.`,
  searchQString: 'q는 문자열 하나여야 합니다.',
  searchQMax: `q는 ${SEARCH_Q_MAX_LENGTH}자 이하여야 합니다.`,
  searchKind: `kind는 ${SEARCH_KINDS.join(', ')} 중 하나여야 합니다.`,
  searchCategoryIds: 'categoryIds는 쉼표로 구분하거나 반복해서 보낸 UUID여야 합니다.',
  searchCategoryIdsMax: `categoryIds는 최대 ${SEARCH_CATEGORY_IDS_MAX}개입니다.`,
  searchSort: `sort는 ${SEARCH_SORTS.join(', ')} 중 하나여야 합니다.`,
  searchPage: 'page는 1 이상의 정수여야 합니다.',
  searchLimit: `limit은 1 ~ ${SEARCH_LIMIT_MAX} 사이의 정수여야 합니다.`,
  virtualId:
    '반복 규칙의 예정 항목(id가 recurring:으로 시작)은 여기서 수정하거나 삭제할 수 없습니다. ' +
    'PUT 또는 DELETE /api/recurring/:ruleId/occurrences/:month를 사용하세요.',
} as const;
