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
