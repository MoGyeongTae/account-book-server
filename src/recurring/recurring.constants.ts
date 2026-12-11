/** 반복일 범위. DB CHECK 제약(recurring_rules_day_of_month_range)과 같아야 합니다. */
export const DAY_OF_MONTH_MIN = 1;
export const DAY_OF_MONTH_MAX = 31;

/** 화면에 그려 주기만 하는 예정 항목의 id 접두사. 실제 내역 id(UUID)와 겹치지 않습니다. */
export const VIRTUAL_ID_PREFIX = 'recurring:';

export const RECURRING_MESSAGES = {
  id: 'id는 UUID 형식이어야 합니다.',
  month: '월은 YYYY-MM 형식이어야 합니다.',
  dayOfMonth: `반복일은 ${DAY_OF_MONTH_MIN} ~ ${DAY_OF_MONTH_MAX} 사이의 정수여야 합니다.`,
  startMonth: '시작 월은 YYYY-MM 형식이어야 합니다.',
  endMonth: '종료 월은 YYYY-MM 형식 또는 null이어야 합니다.',
  monthOrder: '종료 월은 시작 월보다 빠를 수 없습니다.',
  isActive: 'isActive는 true 또는 false여야 합니다.',
  notFound: '반복 규칙을 찾을 수 없습니다.',
  monthOutOfRange: '반복 규칙의 시작 월 ~ 종료 월 밖의 달입니다.',
  occurrenceDate: '날짜는 수정하려는 달 안의 날짜여야 합니다.',
} as const;
