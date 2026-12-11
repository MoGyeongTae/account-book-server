import { Injectable, UnauthorizedException } from '@nestjs/common';
import { INVALID_ACCESS_MESSAGE } from '../auth/auth.service';
import { resolveBudgetPeriod } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import { findBudgetCycleStartDay } from './budget-cycle';
import { BudgetResponseDto } from './dto/budget-response.dto';
import { BudgetSettingsResponseDto } from './dto/budget-settings.dto';
import { BudgetWithPeriodResponseDto } from './dto/budget-with-period-response.dto';

@Injectable()
export class BudgetsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 그 달에 적용되는 예산. 그 달 기록이 없으면 이전 달 중 가장 최근 기록을 이어받습니다.
   * 가장 최근 기록이 null(해제)이면 예산이 없습니다.
   * month는 "YYYY-MM" 고정 길이라 문자열 비교가 날짜 순서와 같습니다.
   * 사용자의 예산 시작일과 그 달의 예산 기간(period)도 함께 돌려줍니다.
   */
  async get(userId: string, month: string): Promise<BudgetWithPeriodResponseDto> {
    const [cycleStartDay, latest] = await Promise.all([
      findBudgetCycleStartDay(this.prisma, userId),
      this.prisma.monthlyBudget.findFirst({
        where: { userId, month: { lte: month } },
        orderBy: { month: 'desc' },
        select: { month: true, amount: true },
      }),
    ]);
    const extra = { cycleStartDay, period: resolveBudgetPeriod(month, cycleStartDay) };

    if (!latest || latest.amount === null) {
      return { month, amount: null, isInherited: false, sourceMonth: null, ...extra };
    }
    return {
      month,
      amount: latest.amount,
      isInherited: latest.month !== month,
      sourceMonth: latest.month,
      ...extra,
    };
  }

  /** 예산 시작일 설정 */
  async getSettings(userId: string): Promise<BudgetSettingsResponseDto> {
    return { cycleStartDay: await findBudgetCycleStartDay(this.prisma, userId) };
  }

  /** 예산 시작일을 바꿉니다. 예산 조회와 월별 요약이 바로 새 기간을 씁니다. */
  async updateSettings(userId: string, cycleStartDay: number): Promise<BudgetSettingsResponseDto> {
    const { count } = await this.prisma.user.updateMany({
      where: { id: userId },
      data: { budgetCycleStartDay: cycleStartDay },
    });
    if (count === 0) {
      // 토큰은 유효하지만 사용자가 지워진 경우
      throw new UnauthorizedException(INVALID_ACCESS_MESSAGE);
    }
    return { cycleStartDay };
  }

  /** 그 달의 예산을 정합니다. null이면 그 달부터 예산을 해제합니다. */
  async set(userId: string, month: string, amount: number | null): Promise<BudgetResponseDto> {
    await this.prisma.monthlyBudget.upsert({
      where: { userId_month: { userId, month } },
      create: { userId, month, amount },
      update: { amount },
    });
    return { month, amount, isInherited: false, sourceMonth: amount === null ? null : month };
  }

  /** 그 달 기록을 지워 이전 달 예산을 다시 이어받게 합니다. 기록이 없어도 성공입니다. */
  async remove(userId: string, month: string): Promise<void> {
    await this.prisma.monthlyBudget.deleteMany({ where: { userId, month } });
  }
}
