import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { parseDateOnly } from '../common/date-only';
import { SearchSummaryDto } from './dto/search-transactions-response.dto';
import { TransactionResponseDto } from './dto/transaction-response.dto';
import { MESSAGES, SEARCH_RANGE_MAX_DAYS, SearchKind, SearchSort } from './transactions.constants';

const DAY_MS = 24 * 60 * 60 * 1000;

/** 검색 기간(양 끝 포함). from > to이거나 상한을 넘으면 400입니다. */
export function resolveSearchRange(from: string, to: string): { start: Date; end: Date } {
  const start = parseDateOnly(from);
  const end = parseDateOnly(to);
  if (!start || !end) {
    throw new BadRequestException(MESSAGES.date);
  }
  if (start > end) {
    throw new BadRequestException(MESSAGES.rangeOrder);
  }
  const days = (end.getTime() - start.getTime()) / DAY_MS + 1;
  if (days > SEARCH_RANGE_MAX_DAYS) {
    throw new BadRequestException(MESSAGES.searchRangeTooLong);
  }
  return { start, end };
}

/**
 * 저장된 내역 조회에 더할 kind 조건. 세 조건은 서로 겹치지 않고 합치면 저장된 내역 전체입니다.
 * - installment: 할부 회차
 * - recurring: 수정해서 저장한 정기 발생분(isRecurring: true). 예정 항목은 따로 더합니다.
 * - single: 나머지. 규칙이 지워져 isRecurring: false가 된 발생분도 여기에 들어갑니다.
 */
export function storedKindWhere(kind: SearchKind | undefined): Prisma.TransactionWhereInput {
  switch (kind) {
    case 'installment':
      return { installmentPlanId: { not: null } };
    case 'recurring':
      return { installmentPlanId: null, recurringRuleId: { not: null } };
    case 'single':
      return { installmentPlanId: null, recurringRuleId: null };
    default:
      return {};
  }
}

/**
 * 메모가 q를 포함하는지(대소문자 무시). q가 비어 있으면 항상 일치합니다.
 * 저장된 내역과 예정 항목에 같은 규칙을 쓰려고 DB의 LIKE 대신 여기서 비교합니다.
 * 그래서 %, _, \도 특별한 뜻 없이 글자 그대로 비교됩니다.
 */
export function matchesMemo(memo: string | null, q: string | undefined): boolean {
  const needle = (q ?? '').trim().toLowerCase();
  if (needle === '') return true;
  return (memo ?? '').toLowerCase().includes(needle);
}

type SortKeys = Pick<TransactionResponseDto, 'id' | 'date' | 'amount'>;

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * 검색 정렬. 마지막에 항상 유일한 id로 순서를 고정해 페이지 사이에 중복이나 누락이 없게 합니다.
 * 저장된 내역의 id는 UUID, 예정 항목의 id는 "recurring:<ruleId>:<YYYY-MM>"이라 서로 겹치지 않습니다.
 * desc는 같은 기준 asc의 정확한 역순입니다.
 */
export function compareSearchOrder(sort: SearchSort): (a: SortKeys, b: SortKeys) => number {
  const byAmount = sort === 'amount_desc' || sort === 'amount_asc';
  const direction = sort === 'date_desc' || sort === 'amount_desc' ? -1 : 1;
  return (a, b) =>
    direction *
    ((byAmount ? a.amount - b.amount : 0) ||
      compareText(a.date, b.date) ||
      compareText(a.id, b.id));
}

export function summarizeSearch(
  items: readonly Pick<TransactionResponseDto, 'type' | 'amount'>[],
): SearchSummaryDto {
  const summary = { expense: 0, income: 0, balance: 0, expenseCount: 0, incomeCount: 0 };
  for (const { type, amount } of items) {
    summary[type] += amount;
    summary[`${type}Count`] += 1;
  }
  summary.balance = summary.income - summary.expense;
  return summary;
}
