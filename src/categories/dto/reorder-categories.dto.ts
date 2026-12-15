import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsIn, IsUUID } from 'class-validator';
import { CATEGORY_COUNT_MAX, CATEGORY_MESSAGES, TRANSACTION_TYPES } from '../categories.constants';

export class ReorderCategoriesDto {
  @ApiProperty({ enum: TRANSACTION_TYPES, example: TransactionType.expense })
  @IsIn(TRANSACTION_TYPES, { message: CATEGORY_MESSAGES.type })
  type!: TransactionType;

  @ApiProperty({
    type: [String],
    format: 'uuid',
    maxItems: CATEGORY_COUNT_MAX,
    description:
      '그 유형의 내 카테고리 id 전부를 원하는 순서로. 빠지거나 겹치거나 다른 id가 있으면 400. 앞에서부터 sortOrder 0, 1, ...',
  })
  @IsArray({ message: CATEGORY_MESSAGES.orderedIds })
  @ArrayMaxSize(CATEGORY_COUNT_MAX, { message: CATEGORY_MESSAGES.orderedIdsMismatch })
  @IsUUID('all', { each: true, message: CATEGORY_MESSAGES.orderedIds })
  orderedIds!: string[];
}
