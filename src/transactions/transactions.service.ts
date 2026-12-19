import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Transaction, TransactionType } from '@prisma/client';
import {
  CATEGORY_REF_SELECT,
  CategoryRef,
  findCategoryForType,
  toCategoryRef,
} from '../categories/category-ref';
import {
  addOneYear,
  formatDateOnly,
  parseDateOnly,
  parseMonth,
  todayInSeoul,
} from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import {
  filterProjectedOccurrences,
  storedRecurringExclusion,
} from '../recurring/recurring-filter';
import { loadProjectedOccurrences, ProjectedOccurrence } from '../recurring/recurring-projection';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { ListTransactionsQueryDto } from './dto/list-transactions-query.dto';
import { SearchTransactionsQueryDto } from './dto/search-transactions-query.dto';
import { SearchTransactionsResponseDto } from './dto/search-transactions-response.dto';
import { TransactionResponseDto } from './dto/transaction-response.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import {
  compareSearchOrder,
  matchesMemo,
  resolveSearchRange,
  summarizeSearch,
} from './transaction-search';
import { MESSAGES, SEARCH_LIMIT_DEFAULT } from './transactions.constants';

export interface DateRange {
  /** 포함 */
  start: Date;
  /** 포함 */
  end: Date;
}

/** 목록 정렬: 날짜 내림차순, 같은 날짜는 만든 순서 내림차순. 마지막에 id로 순서를 고정합니다. */
const LIST_ORDER: Prisma.TransactionOrderByWithRelationInput[] = [
  { date: 'desc' },
  { createdAt: 'desc' },
  { id: 'desc' },
];

/** 응답에 넣을 카테고리(이름, 색)와 할부 계획의 총 개월 수를 함께 읽는 관계 */
export const TRANSACTION_INCLUDE = {
  category: { select: CATEGORY_REF_SELECT },
  installmentPlan: { select: { totalMonths: true } },
} as const satisfies Prisma.TransactionInclude;

/** 저장된 내역. 카테고리와, 할부 회차면 계획의 totalMonths를 함께 읽어 옵니다(TRANSACTION_INCLUDE). */
export type TransactionRow = Transaction & {
  category: CategoryRef;
  installmentPlan?: { totalMonths: number } | null;
};

/**
 * 저장된 내역 → 응답. 반복 규칙에서 수정해서 저장한 발생분이면 isRecurring: true입니다.
 * 규칙을 지우면 recurringRuleId가 null이 되어 일반 내역처럼 보입니다(recurringMonth도 null로 줍니다).
 * 할부 회차면 installment* 필드를 채웁니다. installmentTotalMonths는 계획을 함께 읽었을 때만 값이 있습니다.
 */
export function toTransactionResponse(row: TransactionRow): TransactionResponseDto {
  const isRecurring = row.recurringRuleId !== null;
  return {
    id: row.id,
    type: row.type,
    date: formatDateOnly(row.date),
    categoryId: row.categoryId,
    category: toCategoryRef(row.category),
    amount: row.amount,
    memo: row.memo,
    isRecurring,
    recurringRuleId: row.recurringRuleId,
    recurringMonth: isRecurring ? row.recurringMonth : null,
    isUpcoming: false,
    installmentPlanId: row.installmentPlanId,
    installmentIndex: row.installmentIndex,
    installmentEndIndex: row.installmentEndIndex,
    installmentTotalMonths: row.installmentPlan?.totalMonths ?? null,
    isPrepaid: row.isPrepaid,
  };
}

/** 아직 저장되지 않은 반복 예정 항목 → 응답 */
export function toVirtualTransactionResponse(item: ProjectedOccurrence): TransactionResponseDto {
  return {
    id: item.id,
    type: item.type,
    date: item.date,
    categoryId: item.categoryId,
    category: toCategoryRef(item.category),
    amount: item.amount,
    memo: item.memo,
    isRecurring: true,
    recurringRuleId: item.ruleId,
    recurringMonth: item.month,
    isUpcoming: item.isUpcoming,
    installmentPlanId: null,
    installmentIndex: null,
    installmentEndIndex: null,
    installmentTotalMonths: null,
    isPrepaid: false,
  };
}

interface Sortable {
  date: string;
  createdAt: Date;
  id: string;
  response: TransactionResponseDto;
}

/** LIST_ORDER와 같은 순서(날짜, 생성 시각, id 내림차순). 예정 항목은 규칙 생성 시각을 씁니다. */
function compareListOrder(a: Sortable, b: Sortable): number {
  return (
    b.date.localeCompare(a.date) ||
    b.createdAt.getTime() - a.createdAt.getTime() ||
    (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
  );
}

/** DTO 검증을 통과한 "YYYY-MM-DD"를 Date로 바꿉니다. */
function toDate(value: string): Date {
  const date = parseDateOnly(value);
  if (!date) {
    throw new BadRequestException(MESSAGES.date);
  }
  return date;
}

/** 목록 쿼리(month 또는 from/to)를 포함 범위로 바꿉니다. 규칙에 어긋나면 400입니다. */
export function resolveListRange(query: ListTransactionsQueryDto): DateRange {
  const { month, from, to } = query;
  const hasRange = from !== undefined || to !== undefined;

  if (month !== undefined) {
    if (hasRange) {
      throw new BadRequestException(MESSAGES.rangeConflict);
    }
    const range = parseMonth(month);
    if (!range) {
      throw new BadRequestException(MESSAGES.month);
    }
    return range;
  }

  if (from === undefined || to === undefined) {
    throw new BadRequestException(MESSAGES.rangeRequired);
  }

  const start = toDate(from);
  const end = toDate(to);
  if (start > end) {
    throw new BadRequestException(MESSAGES.rangeOrder);
  }
  if (end >= addOneYear(start)) {
    throw new BadRequestException(MESSAGES.rangeTooLong);
  }
  return { start, end };
}

/** Prisma가 레코드를 찾지 못했을 때(P2025) 던지는 에러인지 */
function isRecordNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

@Injectable()
export class TransactionsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 저장된 내역과 반복 규칙의 예정 항목을 합쳐 돌려줍니다.
   * includeUpcoming이 false면 날짜가 today 뒤인 예정 항목을 뺍니다.
   * includeRecurringExpense/includeRecurringIncome이 false면 그 유형의 반복 항목(예정 항목과 수정해서 저장한 발생분)을 날짜와 관계없이 뺍니다.
   */
  async list(userId: string, query: ListTransactionsQueryDto): Promise<TransactionResponseDto[]> {
    const { start, end } = resolveListRange(query);
    const [rows, projected] = await Promise.all([
      this.prisma.transaction.findMany({
        where: { userId, date: { gte: start, lte: end }, ...storedRecurringExclusion(query) },
        include: TRANSACTION_INCLUDE,
        orderBy: LIST_ORDER,
      }),
      loadProjectedOccurrences(this.prisma, userId, {
        from: formatDateOnly(start),
        to: formatDateOnly(end),
        today: query.today ?? todayInSeoul(),
      }),
    ]);

    const virtual = filterProjectedOccurrences(projected, query);
    if (virtual.length === 0) {
      return rows.map(toTransactionResponse);
    }

    const items: Sortable[] = [
      ...rows.map((row) => ({
        date: formatDateOnly(row.date),
        createdAt: row.createdAt,
        id: row.id,
        response: toTransactionResponse(row),
      })),
      ...virtual.map((item) => ({
        date: item.date,
        createdAt: item.createdAt,
        id: item.id,
        response: toVirtualTransactionResponse(item),
      })),
    ];
    return items.sort(compareListOrder).map((item) => item.response);
  }

  /**
   * 목록과 같은 방식으로 저장된 내역과 예정 항목을 합친 뒤 조건으로 거르고, 정렬해서 한 페이지를 돌려줍니다.
   * 예정 항목은 DB에 없어 DB에서 페이지를 나눌 수 없으므로, 기간(최대 732일) 안의 일치 항목을 모두 읽어 메모리에서 자릅니다.
   * kind로 한쪽만 필요하면 다른 쪽은 읽지 않습니다.
   */
  async search(
    userId: string,
    query: SearchTransactionsQueryDto,
  ): Promise<SearchTransactionsResponseDto> {
    const { from, to, q, type, kind, categoryIds, sort = 'date_desc' } = query;
    const { page = 1, limit = SEARCH_LIMIT_DEFAULT } = query;
    const { start, end } = resolveSearchRange(from, to);

    const [rows, projected] = await Promise.all([
      kind === 'recurring'
        ? []
        : this.prisma.transaction.findMany({
            where: {
              userId,
              date: { gte: start, lte: end },
              type,
              categoryId: categoryIds && { in: categoryIds },
              installmentPlanId:
                kind === 'single' ? null : kind === 'installment' ? { not: null } : undefined,
            },
            include: TRANSACTION_INCLUDE,
          }),
      kind === 'single' || kind === 'installment'
        ? []
        : loadProjectedOccurrences(this.prisma, userId, { from, to, today: todayInSeoul() }),
    ]);

    const virtual = projected.filter(
      (item) =>
        (type === undefined || item.type === type) &&
        (categoryIds === undefined || categoryIds.includes(item.categoryId)),
    );
    const matched = [
      ...rows.map(toTransactionResponse),
      ...virtual.map(toVirtualTransactionResponse),
    ]
      .filter((item) => matchesMemo(item.memo, q))
      .sort(compareSearchOrder(sort));

    const offset = (page - 1) * limit;
    return {
      items: matched.slice(offset, offset + limit),
      page,
      limit,
      totalCount: matched.length,
      hasMore: offset + limit < matched.length,
      summary: summarizeSearch(matched),
    };
  }

  async create(userId: string, dto: CreateTransactionDto): Promise<TransactionResponseDto> {
    await findCategoryForType(this.prisma, userId, dto.categoryId, dto.type);

    const row = await this.prisma.transaction.create({
      data: {
        userId,
        type: dto.type,
        date: toDate(dto.date),
        categoryId: dto.categoryId,
        amount: dto.amount,
        memo: dto.memo ?? '',
      },
      include: TRANSACTION_INCLUDE,
    });
    return toTransactionResponse(row);
  }

  /** 다른 사람의 내역이나 없는 id는 구분하지 않고 404입니다. */
  async update(
    userId: string,
    id: string,
    dto: UpdateTransactionDto,
  ): Promise<TransactionResponseDto> {
    const existing = await this.prisma.transaction.findFirst({ where: { id, userId } });
    if (!existing) {
      throw new NotFoundException(MESSAGES.notFound);
    }

    const type = dto.type ?? existing.type;
    // 할부 회차는 지출 내역으로만 둡니다(금액, 날짜, 카테고리, 메모는 고칠 수 있습니다).
    if (existing.installmentPlanId !== null && type !== TransactionType.expense) {
      throw new BadRequestException(MESSAGES.installmentType);
    }
    // type이나 categoryId 하나만 보내도 기존 값과 합쳐 내 카테고리인지, 유형이 맞는지 검사합니다.
    if (dto.type !== undefined || dto.categoryId !== undefined) {
      await findCategoryForType(this.prisma, userId, dto.categoryId ?? existing.categoryId, type);
    }

    const data: Prisma.TransactionUncheckedUpdateInput = {
      type: dto.type,
      categoryId: dto.categoryId,
      amount: dto.amount,
      memo: dto.memo,
      date: dto.date === undefined ? undefined : toDate(dto.date),
    };

    try {
      // 조회와 수정 사이에 지워졌을 수도 있으므로 소유자 조건을 다시 겁니다.
      const row = await this.prisma.transaction.update({
        where: { id, userId },
        data,
        include: TRANSACTION_INCLUDE,
      });
      return toTransactionResponse(row);
    } catch (error) {
      if (isRecordNotFound(error)) {
        throw new NotFoundException(MESSAGES.notFound);
      }
      throw error;
    }
  }

  /**
   * 다른 사람의 내역이나 없는 id는 구분하지 않고 404입니다.
   * 반복 규칙의 발생분을 수정해서 저장한 내역이면, 지운 뒤 예정 항목으로 다시 나타나지 않도록 그 달을 건너뛴 것으로 기록합니다.
   * 할부 회차 내역도 한 건씩 지울 수 있습니다(계획과 다른 회차는 그대로 남습니다).
   */
  async remove(userId: string, id: string): Promise<void> {
    const existing = await this.prisma.transaction.findFirst({
      where: { id, userId },
      select: { recurringRuleId: true, recurringMonth: true },
    });
    if (!existing) {
      throw new NotFoundException(MESSAGES.notFound);
    }

    const { recurringRuleId: ruleId, recurringMonth: month } = existing;
    if (ruleId !== null && month !== null) {
      await this.prisma.$transaction([
        this.prisma.recurringSkip.upsert({
          where: { ruleId_month: { ruleId, month } },
          create: { userId, ruleId, month },
          update: {},
        }),
        this.prisma.transaction.deleteMany({ where: { id, userId } }),
      ]);
      return;
    }

    const { count } = await this.prisma.transaction.deleteMany({ where: { id, userId } });
    if (count === 0) {
      throw new NotFoundException(MESSAGES.notFound);
    }
  }
}
