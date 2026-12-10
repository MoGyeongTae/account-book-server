import { BadRequestException, Injectable } from '@nestjs/common';
import { TransactionType } from '@prisma/client';
import { ALL_CATEGORIES, TRANSACTION_TYPES } from '../categories/categories.constants';
import { formatDateOnly, parseMonth } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import { MESSAGES } from '../transactions/transactions.constants';
import {
  CategoryTotalDto,
  DateTotalDto,
  MonthlySummaryResponseDto,
} from './dto/monthly-summary-response.dto';

@Injectable()
export class SummaryService {
  constructor(private readonly prisma: PrismaService) {}

  /** 월별 합계를 DB에서 집계(GROUP BY)합니다. */
  async monthly(userId: string, month: string): Promise<MonthlySummaryResponseDto> {
    const range = parseMonth(month);
    if (!range) {
      throw new BadRequestException(MESSAGES.month);
    }
    const where = { userId, date: { gte: range.start, lte: range.end } };

    const [categoryGroups, dateGroups] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['type', 'category'],
        where,
        _sum: { amount: true },
      }),
      this.prisma.transaction.groupBy({
        by: ['date', 'type'],
        where,
        _sum: { amount: true },
      }),
    ]);

    const byCategory: CategoryTotalDto[] = categoryGroups
      .map((group) => ({
        type: group.type,
        category: group.category,
        total: group._sum.amount ?? 0,
      }))
      .sort(
        (a, b) =>
          TRANSACTION_TYPES.indexOf(a.type) - TRANSACTION_TYPES.indexOf(b.type) ||
          b.total - a.total ||
          ALL_CATEGORIES.indexOf(a.category) - ALL_CATEGORIES.indexOf(b.category),
      );

    const totals: Record<TransactionType, number> = { income: 0, expense: 0 };
    for (const { type, total } of byCategory) {
      totals[type] += total;
    }

    const dates = new Map<string, DateTotalDto>();
    for (const group of dateGroups) {
      const date = formatDateOnly(group.date);
      const entry = dates.get(date) ?? { date, income: 0, expense: 0 };
      entry[group.type] += group._sum.amount ?? 0;
      dates.set(date, entry);
    }
    const byDate = [...dates.values()].sort((a, b) => a.date.localeCompare(b.date));

    return {
      month,
      incomeTotal: totals.income,
      expenseTotal: totals.expense,
      balance: totals.income - totals.expense,
      byCategory,
      byDate,
    };
  }
}
