import { addMonths, clampDayOfMonth, formatDateOnly } from '../common/date-only';

/**
 * 무이자 할부 회차 계산(순수 함수). DB 없이 단위 테스트합니다.
 */

/**
 * 총액을 개월 수로 나눕니다. 모든 회차는 floor(total / months)이고, 나머지는 1회차에 더합니다.
 * 예) 100,000원 3개월 → [33,334, 33,333, 33,333]
 */
export function splitInstallmentAmounts(totalAmount: number, totalMonths: number): number[] {
  const base = Math.floor(totalAmount / totalMonths);
  const remainder = totalAmount - base * totalMonths;
  return Array.from({ length: totalMonths }, (_, i) => (i === 0 ? base + remainder : base));
}

/**
 * 회차별 날짜 "YYYY-MM-DD". 1회차는 startDate, 이후 매달 같은 날이고 그 달에 없는 날이면 말일입니다.
 * 예) 2026-01-31 3개월 → 2026-01-31, 2026-02-28, 2026-03-31
 * startDate는 호출 전에 검증하세요(형식이 틀리면 RangeError).
 */
export function installmentDates(startDate: string, totalMonths: number): string[] {
  const startMonth = startDate.slice(0, 7);
  const day = Number(startDate.slice(8, 10));
  return Array.from({ length: totalMonths }, (_, i) => {
    const month = addMonths(startMonth, i);
    if (month === null) {
      throw new RangeError(`startDate는 YYYY-MM-DD이어야 합니다: ${startDate}`);
    }
    return clampDayOfMonth(month, day);
  });
}

/** 회차 계산에 쓰는 내역 필드 */
export interface InstallmentRow {
  id: string;
  date: Date;
  amount: number;
  installmentIndex: number | null;
  installmentEndIndex: number | null;
  isPrepaid: boolean;
}

/** 이 내역이 덮는 회차 수. 선결제로 합친 내역이면 여러 회차입니다. */
export function coveredCount(row: InstallmentRow): number {
  const start = row.installmentIndex ?? 0;
  return (row.installmentEndIndex ?? start) - start + 1;
}

/** 낸 회차: 날짜가 today 이전(포함)이거나 선결제한 것 */
export function isPaid(row: InstallmentRow, today: string): boolean {
  return row.isPrepaid || formatDateOnly(row.date) <= today;
}

export type InstallmentStatus = 'active' | 'matured' | 'settled';

export interface InstallmentPayment {
  /** 내역 id */
  id: string;
  /** 회차 */
  index: number;
  date: string;
  amount: number;
}

export interface InstallmentProgress {
  paidCount: number;
  paidAmount: number;
  remainingCount: number;
  remainingAmount: number;
  status: InstallmentStatus;
  /** 남은 회차, 회차 오름차순 */
  unpaidInstallments: InstallmentPayment[];
  /** 가장 이른 남은 회차 */
  nextPayment: InstallmentPayment | null;
  /** 연결된 내역 중 가장 늦은 날짜. 내역이 없으면 null */
  endDate: string | null;
}

/**
 * 계획의 내역으로 진행 상황을 계산합니다.
 * - status: settledAt이 있으면 'settled'(선결제로 완납), 남은 회차가 없으면 'matured'(만기), 아니면 'active'
 */
export function computeProgress(
  rows: InstallmentRow[],
  settledAt: Date | null,
  today: string,
): InstallmentProgress {
  let paidCount = 0;
  let paidAmount = 0;
  let remainingCount = 0;
  let remainingAmount = 0;
  let endDate: string | null = null;
  const unpaidInstallments: InstallmentPayment[] = [];

  for (const row of rows) {
    const date = formatDateOnly(row.date);
    if (endDate === null || date > endDate) {
      endDate = date;
    }
    if (isPaid(row, today)) {
      paidCount += coveredCount(row);
      paidAmount += row.amount;
    } else {
      remainingCount += coveredCount(row);
      remainingAmount += row.amount;
      unpaidInstallments.push({
        id: row.id,
        index: row.installmentIndex ?? 0,
        date,
        amount: row.amount,
      });
    }
  }
  unpaidInstallments.sort((a, b) => a.index - b.index || a.date.localeCompare(b.date));

  const status: InstallmentStatus =
    settledAt !== null ? 'settled' : remainingCount === 0 ? 'matured' : 'active';

  return {
    paidCount,
    paidAmount,
    remainingCount,
    remainingAmount,
    status,
    unpaidInstallments,
    nextPayment: unpaidInstallments[0] ?? null,
    endDate,
  };
}

/** today가 속한 달부터 months개월의 "YYYY-MM" 목록 */
export function timelineMonths(today: string, months: number): string[] {
  const first = today.slice(0, 7);
  return Array.from({ length: months }, (_, i) => addMonths(first, i) ?? first);
}
