import { BadRequestException, Injectable } from '@nestjs/common';
import { TransactionType } from '@prisma/client';
import { ALL_CATEGORIES, TRANSACTION_TYPES } from '../categories/categories.constants';
import { findBudgetCycleStartDay } from '../budgets/budget-cycle';
import {
  formatDateOnly,
  parseDateOnly,
  parseMonth,
  resolveBudgetPeriod,
  todayInSeoul,
} from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import {
  filterProjectedOccurrences,
  RecurringFilterOptions,
  storedRecurringExclusion,
} from '../recurring/recurring-filter';
import { loadProjectedOccurrences } from '../recurring/recurring-projection';
import { MESSAGES } from '../transactions/transactions.constants';
import {
  CategoryTotalDto,
  DateTotalDto,
  MonthlySummaryResponseDto,
} from './dto/monthly-summary-response.dto';

/** includeUpcoming, includeRecurringExpense, includeRecurringIncome은 모두 기본 true이고 AND로 겹칩니다. */
export interface MonthlySummaryOptions extends RecurringFilterOptions {
  /** isUpcoming 기준 날짜 "YYYY-MM-DD". 기본 KST 오늘 */
  today?: string;
}

@Injectable()
export class SummaryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 예산 월 합계를 DB에서 집계(GROUP BY)합니다.
   * 기간은 사용자의 예산 시작일로 정합니다(시작일 1이면 그 달 1일 ~ 말일, 25면 전달 25일 ~ 그 달 24일).
   * 아직 저장되지 않은 반복 규칙 발생분(예정 항목)도 더합니다. includeUpcoming이 false면 today 뒤의 예정 항목은 뺍니다.
   * includeRecurringExpense/includeRecurringIncome이 false면 그 유형의 반복 항목(예정 항목과 수정해서 저장한 발생분)을 날짜와 관계없이 모든 합계에서 뺍니다.
   */
  async monthly(
    userId: string,
    month: string,
    options: MonthlySummaryOptions = {},
  ): Promise<MonthlySummaryResponseDto> {
    if (!parseMonth(month)) {
      throw new BadRequestException(MESSAGES.month);
    }
    const cycleStartDay = await findBudgetCycleStartDay(this.prisma, userId);
    const period = resolveBudgetPeriod(month, cycleStartDay);
    const where = {
      userId,
      date: { gte: parseDateOnly(period.from)!, lte: parseDateOnly(period.to)! },
      ...storedRecurringExclusion(options),
    };

    const [categoryGroups, dateGroups, projected] = await Promise.all([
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
      loadProjectedOccurrences(this.prisma, userId, {
        ...period,
        today: options.today ?? todayInSeoul(),
      }),
    ]);

    const virtual = filterProjectedOccurrences(projected, options);

    const categories = new Map<string, CategoryTotalDto>();
    const addCategory = (
      type: TransactionType,
      category: CategoryTotalDto['category'],
      amount: number,
    ) => {
      const key = `${type}:${category}`;
      const entry = categories.get(key) ?? { type, category, total: 0 };
      entry.total += amount;
      categories.set(key, entry);
    };
    for (const group of categoryGroups) {
      addCategory(group.type, group.category, group._sum.amount ?? 0);
    }
    for (const item of virtual) {
      addCategory(item.type, item.category, item.amount);
    }

    const byCategory: CategoryTotalDto[] = [...categories.values()].sort(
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
    for (const item of virtual) {
      const entry = dates.get(item.date) ?? { date: item.date, income: 0, expense: 0 };
      entry[item.type] += item.amount;
      dates.set(item.date, entry);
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
