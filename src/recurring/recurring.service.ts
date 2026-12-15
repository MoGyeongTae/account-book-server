import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, RecurringRule, TransactionType } from '@prisma/client';
import {
  CATEGORY_REF_INCLUDE,
  CategoryRef,
  findCategoryForType,
  toCategoryRef,
} from '../categories/category-ref';
import { currentMonthInSeoul, monthOfDate, parseDateOnly } from '../common/date-only';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionResponseDto } from '../transactions/dto/transaction-response.dto';
import { MESSAGES } from '../transactions/transactions.constants';
import { TRANSACTION_INCLUDE, toTransactionResponse } from '../transactions/transactions.service';
import { CreateRecurringRuleDto } from './dto/create-recurring-rule.dto';
import { PutOccurrenceDto } from './dto/put-occurrence.dto';
import {
  RecurringRuleListResponseDto,
  RecurringRuleResponseDto,
} from './dto/recurring-rule-response.dto';
import { UpdateRecurringRuleDto } from './dto/update-recurring-rule.dto';
import { isMonthInRule, occurrenceDate } from './recurring-projection';
import { RECURRING_MESSAGES } from './recurring.constants';

/** 목록 정렬: 반복일 오름차순, 같은 날은 만든 순서. 마지막에 id로 순서를 고정합니다. */
const RULE_ORDER: Prisma.RecurringRuleOrderByWithRelationInput[] = [
  { dayOfMonth: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
];

/** 규칙과 응답에 넣을 카테고리(이름, 색) */
export type RecurringRuleRow = RecurringRule & { category: CategoryRef };

export function toRecurringRuleResponse(rule: RecurringRuleRow): RecurringRuleResponseDto {
  return {
    id: rule.id,
    type: rule.type,
    categoryId: rule.categoryId,
    category: toCategoryRef(rule.category),
    amount: rule.amount,
    memo: rule.memo,
    dayOfMonth: rule.dayOfMonth,
    startMonth: rule.startMonth,
    endMonth: rule.endMonth,
    isActive: rule.isActive,
  };
}

function assertMonthOrder(startMonth: string, endMonth: string | null): void {
  if (endMonth !== null && endMonth < startMonth) {
    throw new BadRequestException(RECURRING_MESSAGES.monthOrder);
  }
}

/** Prisma가 레코드를 찾지 못했을 때(P2025) 던지는 에러인지 */
function isRecordNotFound(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025';
}

@Injectable()
export class RecurringService {
  constructor(private readonly prisma: PrismaService) {}

  /** 규칙 목록과 활성 규칙의 한 달 수입/지출 합계 */
  async list(userId: string): Promise<RecurringRuleListResponseDto> {
    const rules = await this.prisma.recurringRule.findMany({
      where: { userId },
      include: CATEGORY_REF_INCLUDE,
      orderBy: RULE_ORDER,
    });

    const totals: Record<TransactionType, number> = { income: 0, expense: 0 };
    for (const rule of rules) {
      if (rule.isActive) totals[rule.type] += rule.amount;
    }
    return {
      rules: rules.map(toRecurringRuleResponse),
      monthlyIncomeTotal: totals.income,
      monthlyExpenseTotal: totals.expense,
    };
  }

  async create(userId: string, dto: CreateRecurringRuleDto): Promise<RecurringRuleResponseDto> {
    await findCategoryForType(this.prisma, userId, dto.categoryId, dto.type);
    const startMonth = dto.startMonth ?? currentMonthInSeoul();
    const endMonth = dto.endMonth ?? null;
    assertMonthOrder(startMonth, endMonth);

    const rule = await this.prisma.recurringRule.create({
      data: {
        userId,
        type: dto.type,
        categoryId: dto.categoryId,
        amount: dto.amount,
        memo: dto.memo ?? '',
        dayOfMonth: dto.dayOfMonth,
        startMonth,
        endMonth,
      },
      include: CATEGORY_REF_INCLUDE,
    });
    return toRecurringRuleResponse(rule);
  }

  /** 다른 사람의 규칙이나 없는 id는 구분하지 않고 404입니다. */
  async update(
    userId: string,
    id: string,
    dto: UpdateRecurringRuleDto,
  ): Promise<RecurringRuleResponseDto> {
    const existing = await this.findRule(userId, id);

    // type이나 categoryId 하나만 보내도 기존 값과 합쳐 내 카테고리인지, 유형이 맞는지 검사합니다.
    if (dto.type !== undefined || dto.categoryId !== undefined) {
      await findCategoryForType(
        this.prisma,
        userId,
        dto.categoryId ?? existing.categoryId,
        dto.type ?? existing.type,
      );
    }
    assertMonthOrder(
      dto.startMonth ?? existing.startMonth,
      dto.endMonth === undefined ? existing.endMonth : dto.endMonth,
    );

    try {
      const rule = await this.prisma.recurringRule.update({
        where: { id, userId },
        data: {
          type: dto.type,
          categoryId: dto.categoryId,
          amount: dto.amount,
          memo: dto.memo,
          dayOfMonth: dto.dayOfMonth,
          startMonth: dto.startMonth,
          endMonth: dto.endMonth,
          isActive: dto.isActive,
        },
        include: CATEGORY_REF_INCLUDE,
      });
      return toRecurringRuleResponse(rule);
    } catch (error) {
      if (isRecordNotFound(error)) {
        throw new NotFoundException(RECURRING_MESSAGES.notFound);
      }
      throw error;
    }
  }

  /**
   * 규칙을 지웁니다. 건너뛴 기록은 함께 지워지고(Cascade),
   * 수정해서 저장한 발생분은 일반 내역으로 남습니다(recurringRuleId → null).
   */
  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.recurringRule.deleteMany({ where: { id, userId } });
    if (count === 0) {
      throw new NotFoundException(RECURRING_MESSAGES.notFound);
    }
  }

  /**
   * month 발생분을 수정해서 실제 내역으로 저장(없으면 생성, 있으면 수정)하고, 그 달의 건너뛰기 기록은 지웁니다.
   * 본문에서 뺀 필드는 저장된 발생분의 값, 없으면 규칙의 값을 씁니다.
   */
  async putOccurrence(
    userId: string,
    id: string,
    month: string,
    dto: PutOccurrenceDto,
  ): Promise<TransactionResponseDto> {
    const rule = await this.findRule(userId, id);
    assertMonthInRule(rule, month);

    const key = { recurringRuleId_recurringMonth: { recurringRuleId: id, recurringMonth: month } };
    const existing = await this.prisma.transaction.findUnique({ where: key });

    const categoryId = dto.categoryId ?? existing?.categoryId ?? rule.categoryId;
    await findCategoryForType(this.prisma, userId, categoryId, rule.type);

    let date: Date;
    if (dto.date !== undefined) {
      const parsed = parseDateOnly(dto.date);
      if (!parsed) {
        throw new BadRequestException(MESSAGES.date);
      }
      if (monthOfDate(dto.date) !== month) {
        throw new BadRequestException(RECURRING_MESSAGES.occurrenceDate);
      }
      date = parsed;
    } else {
      date = existing?.date ?? parseDateOnly(occurrenceDate(rule, month))!;
    }

    const data = {
      type: rule.type,
      categoryId,
      date,
      amount: dto.amount ?? existing?.amount ?? rule.amount,
      memo: dto.memo ?? existing?.memo ?? rule.memo,
    };

    const [, row] = await this.prisma.$transaction([
      this.prisma.recurringSkip.deleteMany({ where: { ruleId: id, month } }),
      this.prisma.transaction.upsert({
        where: key,
        create: { userId, recurringRuleId: id, recurringMonth: month, ...data },
        update: data,
        include: TRANSACTION_INCLUDE,
      }),
    ]);
    return toTransactionResponse(row);
  }

  /**
   * month 발생분을 건너뜁니다. 저장해 둔 발생분이 있으면 지웁니다.
   * 이미 건너뛴 달이어도 204입니다(멱등).
   */
  async skipOccurrence(userId: string, id: string, month: string): Promise<void> {
    const rule = await this.findRule(userId, id);
    assertMonthInRule(rule, month);

    await this.prisma.$transaction([
      this.prisma.recurringSkip.upsert({
        where: { ruleId_month: { ruleId: id, month } },
        create: { userId, ruleId: id, month },
        update: {},
      }),
      this.prisma.transaction.deleteMany({
        where: { userId, recurringRuleId: id, recurringMonth: month },
      }),
    ]);
  }

  private async findRule(userId: string, id: string): Promise<RecurringRule> {
    const rule = await this.prisma.recurringRule.findFirst({ where: { id, userId } });
    if (!rule) {
      throw new NotFoundException(RECURRING_MESSAGES.notFound);
    }
    return rule;
  }
}

function assertMonthInRule(rule: RecurringRule, month: string): void {
  if (!isMonthInRule(rule, month)) {
    throw new BadRequestException(RECURRING_MESSAGES.monthOutOfRange);
  }
}
