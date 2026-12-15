import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import {
  CATEGORY_COLORS,
  CATEGORY_COUNT_MAX,
  CATEGORY_COUNT_MIN,
  TRANSACTION_TYPES,
} from '../categories.constants';

/** 이 카테고리를 쓰는 항목 수. 0이 아니면 지울 때 replacementCategoryId가 필요합니다. */
export class CategoryUsageDto {
  @ApiProperty({
    type: 'integer',
    example: 12,
    description: '거래 내역 수 (할부 회차, 수정해서 저장한 반복 발생분 포함)',
  })
  transactions!: number;

  @ApiProperty({ type: 'integer', example: 1, description: '반복 규칙 수' })
  recurringRules!: number;

  @ApiProperty({ type: 'integer', example: 0, description: '할부 계획 수' })
  installments!: number;

  @ApiProperty({ type: 'integer', example: 13, description: '세 값의 합' })
  total!: number;
}

export class CategoryResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: TRANSACTION_TYPES, example: TransactionType.expense })
  type!: TransactionType;

  @ApiProperty({ example: '식비', description: '1 ~ 12자 (앞뒤 공백 제외)' })
  name!: string;

  @ApiProperty({ enum: CATEGORY_COLORS, example: 'coral', description: '색상 프리셋 키' })
  color!: string;

  @ApiProperty({ type: 'integer', example: 0, description: '유형 안에서의 표시 순서 (0부터)' })
  sortOrder!: number;

  @ApiProperty({ type: CategoryUsageDto })
  usageCount!: CategoryUsageDto;
}

export class CategoryLimitsDto {
  @ApiProperty({ type: 'integer', example: CATEGORY_COUNT_MIN, description: '유형마다 최소 개수' })
  min!: number;

  @ApiProperty({ type: 'integer', example: CATEGORY_COUNT_MAX, description: '유형마다 최대 개수' })
  max!: number;
}

export class CategoriesResponseDto {
  @ApiProperty({ type: [CategoryResponseDto], description: '수입 카테고리. sortOrder 오름차순' })
  income!: CategoryResponseDto[];

  @ApiProperty({ type: [CategoryResponseDto], description: '지출 카테고리. sortOrder 오름차순' })
  expense!: CategoryResponseDto[];

  @ApiProperty({ type: CategoryLimitsDto })
  limits!: CategoryLimitsDto;

  @ApiProperty({
    enum: CATEGORY_COLORS,
    isArray: true,
    example: CATEGORY_COLORS,
    description: '쓸 수 있는 색상 프리셋 키 (10개)',
  })
  colorPresets!: string[];
}
