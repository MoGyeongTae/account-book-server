import { RecurringRule, TransactionType } from '@prisma/client';
import { CATEGORY_REF_INCLUDE, CategoryRef } from '../categories/category-ref';
import { clampDayOfMonth, monthOfDate, monthsBetween } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import { VIRTUAL_ID_PREFIX } from './recurring.constants';

/** 예정 항목 계산에 필요한 규칙 필드. 응답에 넣을 카테고리(이름, 색)를 함께 읽어 옵니다. */
export type ProjectableRule = Pick<
  RecurringRule,
  | 'id'
  | 'type'
  | 'categoryId'
  | 'amount'
  | 'memo'
  | 'dayOfMonth'
  | 'startMonth'
  | 'endMonth'
  | 'isActive'
  | 'createdAt'
> & { category: CategoryRef };

/** 아직 저장되지 않은(수정하지도 건너뛰지도 않은) 반복 규칙의 한 달 발생분 */
export interface ProjectedOccurrence {
  /** "recurring:<ruleId>:<YYYY-MM>" */
  id: string;
  ruleId: string;
  /** "YYYY-MM" */
  month: string;
  type: TransactionType;
  /** "YYYY-MM-DD" */
  date: string;
  categoryId: string;
  category: CategoryRef;
  amount: number;
  memo: string;
  /** 같은 날짜 안에서 정렬할 때 쓰는 규칙 생성 시각 */
  createdAt: Date;
  /** date가 today보다 뒤면 true */
  isUpcoming: boolean;
}

export interface ProjectionRange {
  /** "YYYY-MM-DD" (포함) */
  from: string;
  /** "YYYY-MM-DD" (포함) */
  to: string;
  /** isUpcoming 기준 날짜 "YYYY-MM-DD" */
  today: string;
}

export function virtualOccurrenceId(ruleId: string, month: string): string {
  return `${VIRTUAL_ID_PREFIX}${ruleId}:${month}`;
}

/** 수정·건너뛰기 집합의 키 */
export function occurrenceKey(ruleId: string, month: string): string {
  return `${ruleId}:${month}`;
}

/** 반복 규칙의 그 달 발생 날짜. 반복일이 말일보다 크면 말일입니다. */
export function occurrenceDate(rule: Pick<ProjectableRule, 'dayOfMonth'>, month: string): string {
  return clampDayOfMonth(month, rule.dayOfMonth);
}

/** month가 규칙의 시작 월 ~ 종료 월(없으면 끝없음) 안인지 */
export function isMonthInRule(
  rule: Pick<ProjectableRule, 'startMonth' | 'endMonth'>,
  month: string,
): boolean {
  return month >= rule.startMonth && (rule.endMonth === null || month <= rule.endMonth);
}

/**
 * from ~ to 범위에 들어오는 반복 규칙 발생분을 계산합니다(DB 접근 없음).
 * - 비활성 규칙은 건너뜁니다.
 * - 규칙의 시작 월 ~ 종료 월 안의 각 달에 대해 (말일로 당긴) 날짜가 범위 안이면 하나씩 만듭니다.
 * - excluded(occurrenceKey)에 있는 달은 이미 수정해서 저장했거나 건너뛴 달이라 만들지 않습니다.
 * 결과는 날짜 오름차순, 같은 날짜는 규칙 생성 순서입니다.
 */
export function projectOccurrences(
  rules: readonly ProjectableRule[],
  range: ProjectionRange,
  excluded: ReadonlySet<string> = new Set(),
): ProjectedOccurrence[] {
  const fromMonth = monthOfDate(range.from);
  const toMonth = monthOfDate(range.to);
  const occurrences: ProjectedOccurrence[] = [];

  for (const rule of rules) {
    if (!rule.isActive) continue;
    const first = rule.startMonth > fromMonth ? rule.startMonth : fromMonth;
    const last = rule.endMonth !== null && rule.endMonth < toMonth ? rule.endMonth : toMonth;

    for (const month of monthsBetween(first, last)) {
      const date = occurrenceDate(rule, month);
      if (date < range.from || date > range.to) continue;
      if (excluded.has(occurrenceKey(rule.id, month))) continue;
      occurrences.push({
        id: virtualOccurrenceId(rule.id, month),
        ruleId: rule.id,
        month,
        type: rule.type,
        date,
        categoryId: rule.categoryId,
        category: rule.category,
        amount: rule.amount,
        memo: rule.memo,
        createdAt: rule.createdAt,
        isUpcoming: date > range.today,
      });
    }
  }

  return occurrences.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  );
}

/**
 * 사용자의 활성 반복 규칙 중 from ~ to에 걸리는 것을 읽어, 저장된 발생분과 건너뛴 달을 뺀 예정 항목을 돌려줍니다.
 * 규칙이 없으면 쿼리 한 번으로 끝납니다.
 */
export async function loadProjectedOccurrences(
  prisma: PrismaService,
  userId: string,
  range: ProjectionRange,
): Promise<ProjectedOccurrence[]> {
  const fromMonth = monthOfDate(range.from);
  const toMonth = monthOfDate(range.to);

  const rules = await prisma.recurringRule.findMany({
    where: {
      userId,
      isActive: true,
      startMonth: { lte: toMonth },
      OR: [{ endMonth: null }, { endMonth: { gte: fromMonth } }],
    },
    include: CATEGORY_REF_INCLUDE,
  });
  if (rules.length === 0) return [];

  const ruleIds = rules.map((rule) => rule.id);
  const months = monthsBetween(fromMonth, toMonth);
  const [materialized, skips] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, recurringRuleId: { in: ruleIds }, recurringMonth: { in: months } },
      select: { recurringRuleId: true, recurringMonth: true },
    }),
    prisma.recurringSkip.findMany({
      where: { userId, ruleId: { in: ruleIds }, month: { in: months } },
      select: { ruleId: true, month: true },
    }),
  ]);

  const excluded = new Set<string>();
  for (const row of materialized) {
    if (row.recurringRuleId && row.recurringMonth) {
      excluded.add(occurrenceKey(row.recurringRuleId, row.recurringMonth));
    }
  }
  for (const skip of skips) {
    excluded.add(occurrenceKey(skip.ruleId, skip.month));
  }

  return projectOccurrences(rules, range, excluded);
}
