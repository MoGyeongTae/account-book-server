import { ApiProperty } from '@nestjs/swagger';
import { TransactionCategory } from '@prisma/client';
import { ALL_CATEGORIES } from '../categories.constants';

export class CategoryDto {
  @ApiProperty({ enum: ALL_CATEGORIES, example: TransactionCategory.FOOD })
  code!: TransactionCategory;

  @ApiProperty({ example: '식비' })
  label!: string;
}

export class CategoriesResponseDto {
  @ApiProperty({ type: [CategoryDto], description: '수입 카테고리 (프론트와 같은 순서)' })
  income!: CategoryDto[];

  @ApiProperty({ type: [CategoryDto], description: '지출 카테고리 (프론트와 같은 순서)' })
  expense!: CategoryDto[];
}
