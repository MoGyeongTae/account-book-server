import { BadRequestException, Injectable } from '@nestjs/common';
import { carryOverBudgets } from '../budgets/budget-carry-over';
import { findBudgetCycleStartDay } from '../budgets/budget-cycle';
import {
  addMonths,
  BudgetPeriod,
  formatDateOnly,
  monthsBetween,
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
import { DateTotalDto, MonthlySummaryResponseDto } from './dto/monthly-summary-response.dto';
import {
  TrendMonthDto,
  TrendStatsDto,
  TrendSummaryResponseDto,
} from './dto/trend-summary-response.dto';
import { AmountEntry, CategoryInfo, summarizeCategories } from './summary-aggregation';
import { TREND_MONTHS_DEFAULT } from './summary.constants';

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

    const [categoryGroups, dateGroups, projected, categories] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['type', 'categoryId'],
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
      this.loadCategories(userId),
    ]);

    const virtual = filterProjectedOccurrences(projected, options);
    const totals = summarizeCategories(
      [
        ...categoryGroups.map((group) => ({
          type: group.type,
          categoryId: group.categoryId,
          amount: group._sum.amount ?? 0,
        })),
        ...virtual,
      ],
      categories,
    );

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
      ...totals,
      byDate,
      cycleStartDay,
      period,
    };
  }

  /**
   * month로 끝나는 months개 예산 월의 합계 추이(오래된 달부터 오름차순).
   * 각 달의 기간, 합계, byCategory는 같은 조건의 monthly()와 같습니다(같은 필터와 summarizeCategories를 씁니다).
   * 달마다 쿼리하지 않고 첫 달 기간 시작 ~ 마지막 달 기간 끝을 한 번에 읽어 메모리에서 달별로 나눕니다.
   * 예산 기간은 서로 겹치지 않고 이어지므로 날짜 하나는 정확히 한 달에 들어갑니다.
   * 쿼리 수는 months와 관계없이 고정입니다: 사용자 1, 내역 GROUP BY 1, 예산 2, 카테고리 1, 반복 규칙 1(규칙이 있으면 +2).
   */
  async trend(
    userId: string,
    endMonth: string,
    months: number = TREND_MONTHS_DEFAULT,
    options: MonthlySummaryOptions = {},
  ): Promise<TrendSummaryResponseDto> {
    const firstMonth = parseMonth(endMonth) ? addMonths(endMonth, -(months - 1)) : null;
    if (!firstMonth) {
      throw new BadRequestException(MESSAGES.month);
    }
    const monthList = monthsBetween(firstMonth, endMonth);
    const cycleStartDay = await findBudgetCycleStartDay(this.prisma, userId);
    const periods = monthList.map((month) => resolveBudgetPeriod(month, cycleStartDay));
    const range: BudgetPeriod = { from: periods[0].from, to: periods[periods.length - 1].to };

    const [groups, projected, budgetBefore, budgetRecords, categories] = await Promise.all([
      this.prisma.transaction.groupBy({
        by: ['date', 'type', 'categoryId'],
        where: {
          userId,
          date: { gte: parseDateOnly(range.from)!, lte: parseDateOnly(range.to)! },
          ...storedRecurringExclusion(options),
        },
        _sum: { amount: true },
      }),
      loadProjectedOccurrences(this.prisma, userId, {
        ...range,
        today: options.today ?? todayInSeoul(),
      }),
      this.prisma.monthlyBudget.findFirst({
        where: { userId, month: { lt: firstMonth } },
        orderBy: { month: 'desc' },
        select: { month: true, amount: true },
      }),
      this.prisma.monthlyBudget.findMany({
        where: { userId, month: { gte: firstMonth, lte: endMonth } },
        select: { month: true, amount: true },
      }),
      this.loadCategories(userId),
    ]);

    const buckets: AmountEntry[][] = monthList.map(() => []);
    const bucketOf = (date: string): AmountEntry[] | undefined => {
      const index = periods.findIndex((period) => date >= period.from && date <= period.to);
      return buckets[index];
    };
    for (const group of groups) {
      bucketOf(formatDateOnly(group.date))?.push({
        type: group.type,
        categoryId: group.categoryId,
        amount: group._sum.amount ?? 0,
      });
    }
    for (const item of filterProjectedOccurrences(projected, options)) {
      bucketOf(item.date)?.push(item);
    }

    const budgets = carryOverBudgets(monthList, budgetBefore, budgetRecords);
    const items: TrendMonthDto[] = monthList.map((month, index) => {
      const { incomeTotal, expenseTotal, balance, byCategory } = summarizeCategories(
        buckets[index],
        categories,
      );
      return {
        month,
        period: periods[index],
        incomeTotal,
        expenseTotal,
        balance,
        budgetAmount: budgets[index],
        byCategory,
      };
    });

    return {
      endMonth,
      months: items.length,
      cycleStartDay,
      items,
      stats: trendStats(items),
    };
  }

  /** byCategory에 이름, 색, 순서를 붙이기 위한 사용자의 카테고리 (id → 정보) */
  private async loadCategories(userId: string): Promise<Map<string, CategoryInfo>> {
    const categories = await this.prisma.category.findMany({
      where: { userId },
      select: { id: true, name: true, color: true, sortOrder: true },
    });
    return new Map(categories.map((category) => [category.id, category]));
  }
}

/** 추이 통계. 지출 최대/최소는 지출이 0보다 큰 달 중에서 고르고, 같으면 최근 달입니다. */
export function trendStats(
  items: readonly Pick<TrendMonthDto, 'month' | 'expenseTotal' | 'budgetAmount'>[],
): TrendStatsDto {
  let max: TrendStatsDto['maxExpenseMonth'] = null;
  let min: TrendStatsDto['minExpenseMonth'] = null;
  let expenseSum = 0;
  let budgetTrackedMonths = 0;
  let budgetAchievedMonths = 0;

  // items는 오름차순이므로 >=, <=로 같은 값이면 뒤(최근) 달이 남습니다.
  for (const { month, expenseTotal, budgetAmount } of items) {
    expenseSum += expenseTotal;
    if (budgetAmount !== null) {
      budgetTrackedMonths += 1;
      if (expenseTotal <= budgetAmount) budgetAchievedMonths += 1;
    }
    if (expenseTotal <= 0) continue;
    if (!max || expenseTotal >= max.expenseTotal) max = { month, expenseTotal };
    if (!min || expenseTotal <= min.expenseTotal) min = { month, expenseTotal };
  }

  return {
    averageExpense: items.length === 0 ? 0 : Math.round(expenseSum / items.length),
    maxExpenseMonth: max,
    minExpenseMonth: min,
    budgetTrackedMonths,
    budgetAchievedMonths,
  };
}
