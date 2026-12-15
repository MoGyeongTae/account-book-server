import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';
import {
  CATEGORY_COLORS,
  CATEGORY_MESSAGES,
  CATEGORY_NAME_MAX_LENGTH,
  CategoryColor,
  TRANSACTION_TYPES,
} from '../categories.constants';
import { IsCategoryName, trimName } from './category-name.validator';

export class CreateCategoryDto {
  @ApiProperty({ enum: TRANSACTION_TYPES, example: TransactionType.expense })
  @IsIn(TRANSACTION_TYPES, { message: CATEGORY_MESSAGES.type })
  type!: TransactionType;

  @ApiProperty({
    example: '카페',
    maxLength: CATEGORY_NAME_MAX_LENGTH,
    description: '앞뒤 공백을 지우고 1 ~ 12자. 같은 유형 안에서 겹치면 409',
  })
  @Transform(trimName)
  @IsCategoryName({ message: CATEGORY_MESSAGES.name })
  name!: string;

  @ApiProperty({
    enum: CATEGORY_COLORS,
    required: false,
    example: 'rose',
    description: '빼면 그 유형에서 아직 쓰지 않은 프리셋을 순서대로 골라 줍니다',
  })
  @IsOptional()
  @IsIn(CATEGORY_COLORS, { message: CATEGORY_MESSAGES.color })
  color?: CategoryColor | undefined;
}
