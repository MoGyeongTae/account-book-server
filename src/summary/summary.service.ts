import { BadRequestException, Injectable } from '@nestjs/common';
import { TransactionType } from '@prisma/client';
import { ALL_CATEGORIES, TRANSACTION_TYPES } from '../categories/categories.constants';
import { findBudgetCycleStartDay } from '../budgets/budget-cycle';
import {
  formatDateOnly,
  parseDateOnly,
  parseMonth,
  resolveBudgetPeriod,
} from '../common/date-only';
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

  /**
   * 예산 월 합계를 DB에서 집계(GROUP BY)합니다.
   * 기간은 사용자의 예산 시작일로 정합니다(시작일 1이면 그 달 1일 ~ 말일, 25면 전달 25일 ~ 그 달 24일).
   */
  async monthly(userId: string, month: string): Promise<MonthlySummaryResponseDto> {
    if (!parseMonth(month)) {
      throw new BadRequestException(MESSAGES.month);
    }
    const cycleStartDay = await findBudgetCycleStartDay(this.prisma, userId);
    const period = resolveBudgetPeriod(month, cycleStartDay);
    const where = {
      userId,
      date: { gte: parseDateOnly(period.from)!, lte: parseDateOnly(period.to)! },
    };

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
      cycleStartDay,
      period,
    };
  }
}
