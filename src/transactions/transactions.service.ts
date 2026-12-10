import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Transaction, TransactionCategory, TransactionType } from '@prisma/client';
import {
  CATEGORY_TYPE_MISMATCH_MESSAGE,
  isCategoryOfType,
} from '../categories/categories.constants';
import { addOneYear, formatDateOnly, parseDateOnly, parseMonth } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { ListTransactionsQueryDto } from './dto/list-transactions-query.dto';
import { TransactionResponseDto } from './dto/transaction-response.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { MESSAGES } from './transactions.constants';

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

export function toTransactionResponse(row: Transaction): TransactionResponseDto {
  return {
    id: row.id,
    type: row.type,
    date: formatDateOnly(row.date),
    category: row.category,
    amount: row.amount,
    memo: row.memo,
  };
}

/** DTO 검증을 통과한 "YYYY-MM-DD"를 Date로 바꿉니다. */
function toDate(value: string): Date {
  const date = parseDateOnly(value);
  if (!date) {
    throw new BadRequestException(MESSAGES.date);
  }
  return date;
}

function assertCategoryMatchesType(type: TransactionType, category: TransactionCategory): void {
  if (!isCategoryOfType(type, category)) {
    throw new BadRequestException(CATEGORY_TYPE_MISMATCH_MESSAGE);
  }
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

  async list(userId: string, query: ListTransactionsQueryDto): Promise<TransactionResponseDto[]> {
    const { start, end } = resolveListRange(query);
    const rows = await this.prisma.transaction.findMany({
      where: { userId, date: { gte: start, lte: end } },
      orderBy: LIST_ORDER,
    });
    return rows.map(toTransactionResponse);
  }

  async create(userId: string, dto: CreateTransactionDto): Promise<TransactionResponseDto> {
    assertCategoryMatchesType(dto.type, dto.category);

    const row = await this.prisma.transaction.create({
      data: {
        userId,
        type: dto.type,
        date: toDate(dto.date),
        category: dto.category,
        amount: dto.amount,
        memo: dto.memo ?? '',
      },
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
    const category = dto.category ?? existing.category;
    assertCategoryMatchesType(type, category);

    const data: Prisma.TransactionUpdateInput = {
      type: dto.type,
      category: dto.category,
      amount: dto.amount,
      memo: dto.memo,
      date: dto.date === undefined ? undefined : toDate(dto.date),
    };

    try {
      // 조회와 수정 사이에 지워졌을 수도 있으므로 소유자 조건을 다시 겁니다.
      const row = await this.prisma.transaction.update({ where: { id, userId }, data });
      return toTransactionResponse(row);
    } catch (error) {
      if (isRecordNotFound(error)) {
        throw new NotFoundException(MESSAGES.notFound);
      }
      throw error;
    }
  }

  /** 다른 사람의 내역이나 없는 id는 구분하지 않고 404입니다. */
  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.transaction.deleteMany({ where: { id, userId } });
    if (count === 0) {
      throw new NotFoundException(MESSAGES.notFound);
    }
  }
}
