import { ApiProperty } from '@nestjs/swagger';
import { BudgetPeriodDto } from '../../budgets/dto/budget-period.dto';
import { CategoryTotalDto } from './monthly-summary-response.dto';

/** 추이의 한 달. 합계와 byCategory는 같은 조건의 GET /api/summary/monthly와 같습니다. */
export class TrendMonthDto {
  @ApiProperty({ example: '2026-12', description: '예산 월 (YYYY-MM)' })
  month!: string;

  @ApiProperty({
    type: BudgetPeriodDto,
    description: '그 예산 월이 덮는 날짜 범위 (양 끝 포함)',
  })
  period!: BudgetPeriodDto;

  @ApiProperty({ example: 3000000 })
  incomeTotal!: number;

  @ApiProperty({ example: 52000 })
  expenseTotal!: number;

  @ApiProperty({ example: 2948000, description: 'incomeTotal - expenseTotal (음수 가능)' })
  balance!: number;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    example: 500000,
    description: '그 달에 적용되는 예산(GET /api/budgets의 amount와 같음: 이월 포함, 해제면 null)',
  })
  budgetAmount!: number | null;

  @ApiProperty({
    type: [CategoryTotalDto],
    description: 'GET /api/summary/monthly의 byCategory와 같은 모양과 순서',
  })
  byCategory!: CategoryTotalDto[];
}

export class TrendExpenseMonthDto {
  @ApiProperty({ example: '2026-11' })
  month!: string;

  @ApiProperty({ example: 812000 })
  expenseTotal!: number;
}

export class TrendStatsDto {
  @ApiProperty({ example: 640000, description: '모든 달 expenseTotal 평균 (반올림 정수)' })
  averageExpense!: number;

  @ApiProperty({
    type: TrendExpenseMonthDto,
    nullable: true,
    description: '지출이 0보다 큰 달 중 가장 많은 달. 같으면 최근 달, 없으면 null',
  })
  maxExpenseMonth!: TrendExpenseMonthDto | null;

  @ApiProperty({
    type: TrendExpenseMonthDto,
    nullable: true,
    description: '지출이 0보다 큰 달 중 가장 적은 달. 같으면 최근 달, 없으면 null',
  })
  minExpenseMonth!: TrendExpenseMonthDto | null;

  @ApiProperty({ example: 4, description: 'budgetAmount가 null이 아닌 달 수' })
  budgetTrackedMonths!: number;

  @ApiProperty({
    example: 3,
    description: 'budgetAmount가 null이 아니고 expenseTotal <= budgetAmount인 달 수',
  })
  budgetAchievedMonths!: number;
}

export class TrendSummaryResponseDto {
  @ApiProperty({ example: '2026-12', description: '마지막 예산 월 (요청한 month)' })
  endMonth!: string;

  @ApiProperty({ type: 'integer', example: 6, description: 'items 개수' })
  months!: number;

  @ApiProperty({ type: 'integer', example: 1, description: '사용자의 예산 시작일 (1 ~ 28)' })
  cycleStartDay!: number;

  @ApiProperty({ type: [TrendMonthDto], description: '오래된 달부터 오름차순, endMonth가 마지막' })
  items!: TrendMonthDto[];

  @ApiProperty({ type: TrendStatsDto })
  stats!: TrendStatsDto;
}
