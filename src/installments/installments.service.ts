import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InstallmentPlan, Prisma, TransactionType } from '@prisma/client';
import {
  CATEGORY_REF_INCLUDE,
  CategoryRef,
  findCategoryForType,
  toCategoryRef,
} from '../categories/category-ref';
import { formatDateOnly, parseDateOnly, todayInSeoul } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import { TRANSACTION_INCLUDE, toTransactionResponse } from '../transactions/transactions.service';
import { CreateInstallmentDto } from './dto/create-installment.dto';
import {
  InstallmentListResponseDto,
  InstallmentPlanResponseDto,
  PrepayInstallmentResponseDto,
} from './dto/installment-response.dto';
import { ListInstallmentsQueryDto } from './dto/list-installments-query.dto';
import { PrepayInstallmentDto } from './dto/prepay-installment.dto';
import {
  computeProgress,
  InstallmentRow,
  installmentDates,
  splitInstallmentAmounts,
  timelineMonths,
} from './installment-schedule';
import {
  INSTALLMENT_AMOUNT_MAX,
  INSTALLMENT_MESSAGES,
  INSTALLMENT_TIMELINE_MONTHS,
} from './installments.constants';

/** 진행 상황 계산에 쓰는 회차 내역 필드 */
const ROW_SELECT = {
  id: true,
  date: true,
  amount: true,
  installmentIndex: true,
  installmentEndIndex: true,
  isPrepaid: true,
} as const satisfies Prisma.TransactionSelect;

const ROW_ORDER: Prisma.TransactionOrderByWithRelationInput[] = [
  { installmentIndex: 'asc' },
  { date: 'asc' },
];

/**
 * 계획 삭제 범위. 지금은 계획 전체('all')만 지웁니다.
 * 나중에 ?scope=future(남은 회차만 지우고 낸 회차는 남김)를 더할 자리입니다.
 */
export type InstallmentDeleteScope = 'all';

/** DTO 검증을 통과한 "YYYY-MM-DD"를 Date로 바꿉니다. */
function toDate(value: string, message: string): Date {
  const date = parseDateOnly(value);
  if (!date) {
    throw new BadRequestException(message);
  }
  return date;
}

/** 계획과 응답에 넣을 카테고리(이름, 색) */
export type InstallmentPlanRow = InstallmentPlan & { category: CategoryRef };

/** 계획과 회차 내역 → 요약 응답 */
export function toInstallmentPlanResponse(
  plan: InstallmentPlanRow,
  rows: InstallmentRow[],
  today: string,
): InstallmentPlanResponseDto {
  return {
    id: plan.id,
    categoryId: plan.categoryId,
    category: toCategoryRef(plan.category),
    memo: plan.memo,
    totalAmount: plan.totalAmount,
    totalMonths: plan.totalMonths,
    startDate: formatDateOnly(plan.startDate),
    settledAt: plan.settledAt === null ? null : plan.settledAt.toISOString(),
    ...computeProgress(rows, plan.settledAt, today),
  };
}

/** 같은 값이면 최근에 만든 계획이 앞에 옵니다. */
function byCreatedDesc(a: { createdAt: Date }, b: { createdAt: Date }): number {
  return b.createdAt.getTime() - a.createdAt.getTime();
}

@Injectable()
export class InstallmentsService {
  constructor(private readonly prisma: PrismaService) {}

  /** 계획 1개와 회차 내역 totalMonths개를 한 DB 트랜잭션으로 만듭니다. */
  async create(userId: string, dto: CreateInstallmentDto): Promise<InstallmentPlanResponseDto> {
    if (dto.totalAmount < dto.totalMonths) {
      throw new BadRequestException(INSTALLMENT_MESSAGES.totalAmountBelowMonths);
    }
    const startDate = toDate(dto.startDate, INSTALLMENT_MESSAGES.startDate);
    await findCategoryForType(
      this.prisma,
      userId,
      dto.categoryId,
      TransactionType.expense,
      INSTALLMENT_MESSAGES.category,
    );
    const amounts = splitInstallmentAmounts(dto.totalAmount, dto.totalMonths);
    const dates = installmentDates(dto.startDate, dto.totalMonths);
    const memo = dto.memo ?? '';

    const { plan, rows } = await this.prisma.$transaction(async (tx) => {
      const plan = await tx.installmentPlan.create({
        data: {
          userId,
          categoryId: dto.categoryId,
          totalAmount: dto.totalAmount,
          totalMonths: dto.totalMonths,
          startDate,
          memo,
        },
        include: CATEGORY_REF_INCLUDE,
      });
      const rows = await tx.transaction.createManyAndReturn({
        data: amounts.map((amount, i) => ({
          userId,
          type: TransactionType.expense,
          date: toDate(dates[i], INSTALLMENT_MESSAGES.startDate),
          categoryId: dto.categoryId,
          amount,
          memo,
          installmentPlanId: plan.id,
          installmentIndex: i + 1,
        })),
        select: ROW_SELECT,
      });
      return { plan, rows };
    });

    return toInstallmentPlanResponse(plan, rows, todayInSeoul());
  }

  async list(userId: string, query: ListInstallmentsQueryDto): Promise<InstallmentListResponseDto> {
    const today = query.today ?? todayInSeoul();
    const plans = await this.prisma.installmentPlan.findMany({
      where: { userId },
      include: {
        ...CATEGORY_REF_INCLUDE,
        transactions: { select: ROW_SELECT, orderBy: ROW_ORDER },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    const months = timelineMonths(today, INSTALLMENT_TIMELINE_MONTHS);
    const monthTotals = new Map(months.map((month) => [month, 0]));
    const thisMonth = today.slice(0, 7);
    let thisMonthTotal = 0;

    const active: { createdAt: Date; response: InstallmentPlanResponseDto }[] = [];
    const completed: { createdAt: Date; response: InstallmentPlanResponseDto }[] = [];

    for (const plan of plans) {
      for (const row of plan.transactions) {
        const month = formatDateOnly(row.date).slice(0, 7);
        if (month === thisMonth) {
          thisMonthTotal += row.amount;
        }
        const total = monthTotals.get(month);
        if (total !== undefined) {
          monthTotals.set(month, total + row.amount);
        }
      }
      const response = toInstallmentPlanResponse(plan, plan.transactions, today);
      (response.status === 'active' ? active : completed).push({
        createdAt: plan.createdAt,
        response,
      });
    }

    active.sort(
      (a, b) =>
        (a.response.nextPayment?.date ?? '').localeCompare(b.response.nextPayment?.date ?? '') ||
        byCreatedDesc(a, b),
    );
    completed.sort(
      (a, b) =>
        (b.response.endDate ?? '').localeCompare(a.response.endDate ?? '') || byCreatedDesc(a, b),
    );

    return {
      today,
      summary: {
        activeCount: active.length,
        completedCount: completed.length,
        thisMonthTotal,
        totalRemainingAmount: active.reduce((sum, item) => sum + item.response.remainingAmount, 0),
      },
      timeline: months.map((month) => ({ month, amount: monthTotals.get(month) ?? 0 })),
      active: active.map((item) => item.response),
      completed: completed.map((item) => item.response),
    };
  }

  /**
   * 남은 회차(날짜가 today 뒤이고 선결제하지 않은 것) 중 앞에서부터 count개를 date에 한 번에 냅니다.
   * - count 1: 그 회차의 날짜만 바꾸고 isPrepaid: true
   * - count > 1: 첫 회차 내역에 금액을 합치고(installmentEndIndex = 마지막 회차), 나머지 내역은 지웁니다
   * 남은 회차가 없어지면 계획에 settledAt을 기록합니다. 다른 사람의 계획이나 없는 id는 404입니다.
   */
  async prepay(
    userId: string,
    id: string,
    dto: PrepayInstallmentDto,
  ): Promise<PrepayInstallmentResponseDto> {
    const today = dto.today ?? todayInSeoul();
    const prepayDate = toDate(dto.date ?? today, INSTALLMENT_MESSAGES.date);
    const todayDate = toDate(today, INSTALLMENT_MESSAGES.today);

    return this.prisma.$transaction(async (tx) => {
      // 같은 계획을 동시에 선결제하지 않도록 계획 행을 잠급니다(소유자 확인 겸).
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM installment_plans
        WHERE id = ${id}::uuid AND user_id = ${userId}::uuid
        FOR UPDATE`;
      if (locked.length === 0) {
        throw new NotFoundException(INSTALLMENT_MESSAGES.notFound);
      }

      const unpaid = await tx.transaction.findMany({
        where: { installmentPlanId: id, userId, date: { gt: todayDate }, isPrepaid: false },
        select: ROW_SELECT,
        orderBy: ROW_ORDER,
      });
      if (unpaid.length === 0) {
        throw new BadRequestException(INSTALLMENT_MESSAGES.nothingToPrepay);
      }
      if (dto.count > unpaid.length) {
        throw new BadRequestException(INSTALLMENT_MESSAGES.countExceedsRemaining);
      }

      const targets = unpaid.slice(0, dto.count);
      const [first, ...rest] = targets;
      let data: Prisma.TransactionUpdateInput = { date: prepayDate, isPrepaid: true };
      if (rest.length > 0) {
        const amount = targets.reduce((sum, row) => sum + row.amount, 0);
        if (amount > INSTALLMENT_AMOUNT_MAX) {
          throw new BadRequestException(INSTALLMENT_MESSAGES.prepayAmountMax);
        }
        const last = rest[rest.length - 1];
        data = {
          ...data,
          amount,
          installmentIndex: first.installmentIndex,
          installmentEndIndex: last.installmentEndIndex ?? last.installmentIndex,
        };
        await tx.transaction.deleteMany({
          where: { id: { in: rest.map((row) => row.id) }, userId },
        });
      }
      const prepaid = await tx.transaction.update({
        where: { id: first.id },
        data,
        include: TRANSACTION_INCLUDE,
      });

      const settled = unpaid.length === targets.length;
      const plan = settled
        ? await tx.installmentPlan.update({
            where: { id },
            data: { settledAt: new Date() },
            include: CATEGORY_REF_INCLUDE,
          })
        : await tx.installmentPlan.findUniqueOrThrow({
            where: { id },
            include: CATEGORY_REF_INCLUDE,
          });
      const rows = await tx.transaction.findMany({
        where: { installmentPlanId: id, userId },
        select: ROW_SELECT,
        orderBy: ROW_ORDER,
      });

      return {
        plan: toInstallmentPlanResponse(plan, rows, today),
        transaction: toTransactionResponse(prepaid),
      };
    });
  }

  /** 계획을 지우면 회차 내역도 함께 지워집니다(ON DELETE CASCADE). 다른 사람의 계획이나 없는 id는 404입니다. */
  async remove(userId: string, id: string, scope: InstallmentDeleteScope = 'all'): Promise<void> {
    switch (scope) {
      case 'all': {
        const { count } = await this.prisma.installmentPlan.deleteMany({ where: { id, userId } });
        if (count === 0) {
          throw new NotFoundException(INSTALLMENT_MESSAGES.notFound);
        }
        return;
      }
    }
  }
}
