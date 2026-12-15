import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { BudgetPeriodDto } from '../../budgets/dto/budget-period.dto';
import { CATEGORY_COLORS, TRANSACTION_TYPES } from '../../categories/categories.constants';

export class CategoryTotalDto {
  @ApiProperty({ enum: TRANSACTION_TYPES })
  type!: TransactionType;

  @ApiProperty({ format: 'uuid' })
  categoryId!: string;

  @ApiProperty({ example: '식비' })
  categoryName!: string;

  @ApiProperty({ enum: CATEGORY_COLORS, example: 'coral', description: '색상 프리셋 키' })
  categoryColor!: string;

  @ApiProperty({ example: 52000 })
  total!: number;
}

export class DateTotalDto {
  @ApiProperty({ example: '2026-12-10', description: 'YYYY-MM-DD' })
  date!: string;

  @ApiProperty({ example: 0 })
  income!: number;

  @ApiProperty({ example: 12000 })
  expense!: number;
}

export class MonthlySummaryResponseDto {
  @ApiProperty({ example: '2026-12', description: '요청한 예산 월 (YYYY-MM)' })
  month!: string;

  @ApiProperty({ example: 3000000 })
  incomeTotal!: number;

  @ApiProperty({ example: 52000 })
  expenseTotal!: number;

  @ApiProperty({ example: 2948000, description: 'incomeTotal - expenseTotal (음수 가능)' })
  balance!: number;

  @ApiProperty({
    type: [CategoryTotalDto],
    description:
      '내역이 있는 카테고리만. income 먼저, 그 안에서 합계 내림차순, 같으면 카테고리 순서(sortOrder)',
  })
  byCategory!: CategoryTotalDto[];

  @ApiProperty({
    type: [DateTotalDto],
    description:
      '내역이 있는 날짜만. 날짜 오름차순. 예산 시작일이 1이 아니면 두 달에 걸칠 수 있습니다.',
  })
  byDate!: DateTotalDto[];

  @ApiProperty({ type: 'integer', example: 1, description: '사용자의 예산 시작일 (1 ~ 28)' })
  cycleStartDay!: number;

  @ApiProperty({
    type: BudgetPeriodDto,
    description: '집계한 날짜 범위 (양 끝 포함). 시작일 1이면 그 달 1일 ~ 말일',
  })
  period!: BudgetPeriodDto;
}
