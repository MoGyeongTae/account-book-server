import { ApiProperty } from '@nestjs/swagger';
import { TransactionCategory, TransactionType } from '@prisma/client';
import { ALL_CATEGORIES, TRANSACTION_TYPES } from '../../categories/categories.constants';

export class CategoryTotalDto {
  @ApiProperty({ enum: TRANSACTION_TYPES })
  type!: TransactionType;

  @ApiProperty({ enum: ALL_CATEGORIES })
  category!: TransactionCategory;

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
  @ApiProperty({ example: '2026-12' })
  month!: string;

  @ApiProperty({ example: 3000000 })
  incomeTotal!: number;

  @ApiProperty({ example: 52000 })
  expenseTotal!: number;

  @ApiProperty({ example: 2948000, description: 'incomeTotal - expenseTotal (음수 가능)' })
  balance!: number;

  @ApiProperty({
    type: [CategoryTotalDto],
    description: '내역이 있는 카테고리만. income 먼저, 그 안에서 합계 내림차순',
  })
  byCategory!: CategoryTotalDto[];

  @ApiProperty({ type: [DateTotalDto], description: '내역이 있는 날짜만. 날짜 오름차순' })
  byDate!: DateTotalDto[];
}
