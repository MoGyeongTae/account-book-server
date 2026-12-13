/**
 * 날짜만 있는 값(YYYY-MM-DD)과 월(YYYY-MM)을 다룹니다.
 * DB의 date 컬럼과는 항상 "그 날짜의 UTC 자정" Date로 주고받아서
 * 서버나 DB의 타임존 때문에 날짜가 하루 밀리지 않게 합니다.
 */

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

/** "YYYY-MM-DD" → UTC 자정 Date. 형식이 틀리거나 없는 날짜(2월 30일 등)면 null */
export function parseDateOnly(value: string): Date | null {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) return null;

  const [year, month, day] = match.slice(1).map(Number);
  if (year < 1) return null;

  const date = new Date(Date.UTC(year, month - 1, day));
  // Date.UTC는 0~99년을 1900년대로 바꾸므로 직접 맞춥니다.
  date.setUTCFullYear(year);
  const valid =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return valid ? date : null;
}

/** Date → "YYYY-MM-DD" (UTC 기준) */
export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export interface MonthRange {
  /** 그 달 1일 UTC 자정 (포함) */
  start: Date;
  /** 그 달 마지막 날 UTC 자정 (포함) */
  end: Date;
}

/** "YYYY-MM" → 그 달의 첫날과 마지막 날. 형식이 틀리면 null */
export function parseMonth(value: string): MonthRange | null {
  const match = MONTH_PATTERN.exec(value);
  if (!match) return null;

  const [year, month] = match.slice(1).map(Number);
  if (year < 1 || month < 1 || month > 12) return null;

  const start = parseDateOnly(`${match[1]}-${match[2]}-01`);
  if (!start) return null;
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return { start, end };
}

/** date에서 1년 뒤 같은 날짜(UTC). 2월 29일은 다음 해 3월 1일이 됩니다. */
export function addOneYear(date: Date): Date {
  const next = new Date(date);
  next.setUTCFullYear(next.getUTCFullYear() + 1);
  return next;
}

/** 예산 월이 시작하는 날의 범위. DB CHECK 제약(users_budget_cycle_start_day_range)과 같아야 합니다. */
export const BUDGET_CYCLE_START_DAY_MIN = 1;
export const BUDGET_CYCLE_START_DAY_MAX = 28;
export const BUDGET_CYCLE_START_DAY_DEFAULT = 1;

export interface BudgetPeriod {
  /** 기간 첫날 "YYYY-MM-DD" (포함) */
  from: string;
  /** 기간 마지막 날 "YYYY-MM-DD" (포함) */
  to: string;
}

/**
 * 예산 월 "YYYY-MM"이 실제로 덮는 날짜 범위(양 끝 포함).
 * - startDay 1: 그 달 1일 ~ 말일 (2026-12 → 2026-12-01 ~ 2026-12-31)
 * - startDay 2 ~ 28: 전달 startDay일 ~ 그 달 (startDay - 1)일 (2026-12, 25 → 2026-11-25 ~ 2026-12-24)
 * 28일까지만 받으므로 어느 달에도 없는 날이 생기지 않습니다.
 * month 형식이 틀리거나 startDay가 1 ~ 28 정수가 아니면 RangeError를 던집니다(호출 전에 검증하세요).
 */
export function resolveBudgetPeriod(month: string, startDay: number): BudgetPeriod {
  const range = parseMonth(month);
  if (!range) {
    throw new RangeError(`month는 YYYY-MM이어야 합니다: ${month}`);
  }
  if (
    !Number.isInteger(startDay) ||
    startDay < BUDGET_CYCLE_START_DAY_MIN ||
    startDay > BUDGET_CYCLE_START_DAY_MAX
  ) {
    throw new RangeError(`startDay는 1 ~ 28 정수여야 합니다: ${startDay}`);
  }

  if (startDay === 1) {
    return { from: formatDateOnly(range.start), to: formatDateOnly(range.end) };
  }

  const from = new Date(range.start);
  from.setUTCMonth(from.getUTCMonth() - 1, startDay);
  const to = new Date(range.start);
  to.setUTCDate(startDay - 1);
  return { from: formatDateOnly(from), to: formatDateOnly(to) };
}

/** 서비스 기준 시간대(KST, UTC+9). 일광 절약 시간이 없어 고정 오프셋으로 계산합니다. */
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;

/** now 시각의 한국 날짜 "YYYY-MM-DD" */
export function todayInSeoul(now: Date = new Date()): string {
  return formatDateOnly(new Date(now.getTime() + SEOUL_OFFSET_MS));
}

/** now 시각의 한국 월 "YYYY-MM" */
export function currentMonthInSeoul(now: Date = new Date()): string {
  return todayInSeoul(now).slice(0, 7);
}

/** "YYYY-MM-DD"가 속한 월 "YYYY-MM" (형식은 호출 전에 검증하세요) */
export function monthOfDate(date: string): string {
  return date.slice(0, 7);
}

/**
 * "YYYY-MM"의 day일 "YYYY-MM-DD". day가 그 달 말일보다 크면 말일로 당깁니다
 * (31 → 4월 30일, 2월 28일 또는 29일). month 형식이 틀리면 RangeError를 던집니다.
 */
export function clampDayOfMonth(month: string, day: number): string {
  const range = parseMonth(month);
  if (!range) {
    throw new RangeError(`month는 YYYY-MM이어야 합니다: ${month}`);
  }
  const lastDay = range.end.getUTCDate();
  const date = new Date(range.start);
  date.setUTCDate(Math.min(Math.max(day, 1), lastDay));
  return formatDateOnly(date);
}

/**
 * from ~ to 월 목록 (양 끝 포함, 오름차순). from > to면 빈 배열입니다.
 * 형식이 틀리면 RangeError를 던집니다.
 */
export function monthsBetween(from: string, to: string): string[] {
  const start = parseMonth(from);
  const end = parseMonth(to);
  if (!start || !end) {
    throw new RangeError(`month는 YYYY-MM이어야 합니다: ${from}, ${to}`);
  }
  const months: string[] = [];
  const cursor = new Date(start.start);
  while (cursor <= end.start) {
    months.push(formatDateOnly(cursor).slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return months;
}

/**
 * "YYYY-MM"에서 delta개월 뒤(음수면 앞)의 월 "YYYY-MM".
 * 형식이 틀리거나 결과가 1년 1월보다 앞이면 null입니다.
 */
export function addMonths(month: string, delta: number): string | null {
  const range = parseMonth(month);
  if (!range) return null;
  const cursor = new Date(range.start);
  cursor.setUTCMonth(cursor.getUTCMonth() + delta);
  if (cursor.getUTCFullYear() < 1) return null;
  return formatDateOnly(cursor).slice(0, 7);
}
