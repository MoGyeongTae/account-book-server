import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { BudgetResponseDto } from './dto/budget-response.dto';

@Injectable()
export class BudgetsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 그 달에 적용되는 예산. 그 달 기록이 없으면 이전 달 중 가장 최근 기록을 이어받습니다.
   * 가장 최근 기록이 null(해제)이면 예산이 없습니다.
   * month는 "YYYY-MM" 고정 길이라 문자열 비교가 날짜 순서와 같습니다.
   */
  async get(userId: string, month: string): Promise<BudgetResponseDto> {
    const latest = await this.prisma.monthlyBudget.findFirst({
      where: { userId, month: { lte: month } },
      orderBy: { month: 'desc' },
      select: { month: true, amount: true },
    });

    if (!latest || latest.amount === null) {
      return { month, amount: null, isInherited: false, sourceMonth: null };
    }
    return {
      month,
      amount: latest.amount,
      isInherited: latest.month !== month,
      sourceMonth: latest.month,
    };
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
