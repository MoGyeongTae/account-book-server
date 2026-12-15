import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { TRANSACTION_TYPES } from '../../categories/categories.constants';
import { CategoryRefDto } from '../../categories/dto/category-ref.dto';

export class RecurringRuleResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: TRANSACTION_TYPES })
  type!: TransactionType;

  @ApiProperty({ format: 'uuid', description: '카테고리 id (category.id와 같음)' })
  categoryId!: string;

  @ApiProperty({ type: CategoryRefDto, description: '카테고리 이름과 색' })
  category!: CategoryRefDto;

  @ApiProperty({ example: 1200000, description: '원 단위 정수' })
  amount!: number;

  @ApiProperty({ example: '월급' })
  memo!: string;

  @ApiProperty({ type: 'integer', example: 10, description: '1 ~ 31. 그 달에 없는 날이면 말일' })
  dayOfMonth!: number;

  @ApiProperty({ example: '2026-12', description: '첫 달 YYYY-MM (포함)' })
  startMonth!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: '마지막 달 YYYY-MM (포함). null이면 끝없이 반복',
  })
  endMonth!: string | null;

  @ApiProperty({ example: true })
  isActive!: boolean;
}

export class RecurringRuleListResponseDto {
  @ApiProperty({
    type: [RecurringRuleResponseDto],
    description: '반복일 오름차순, 같은 날은 만든 순서',
  })
  rules!: RecurringRuleResponseDto[];

  @ApiProperty({ example: 1200000, description: '활성(isActive) 수입 규칙 금액 합계 (한 달 기준)' })
  monthlyIncomeTotal!: number;

  @ApiProperty({ example: 43000, description: '활성(isActive) 지출 규칙 금액 합계 (한 달 기준)' })
  monthlyExpenseTotal!: number;
}
