import { ApiProperty } from '@nestjs/swagger';
import { TransactionCategory, TransactionType } from '@prisma/client';
import { ALL_CATEGORIES, TRANSACTION_TYPES } from '../../categories/categories.constants';

/** 프론트 Transaction 타입과 같은 필드입니다. */
export class TransactionResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: TRANSACTION_TYPES })
  type!: TransactionType;

  @ApiProperty({ example: '2026-12-10', description: 'YYYY-MM-DD' })
  date!: string;

  @ApiProperty({ enum: ALL_CATEGORIES })
  category!: TransactionCategory;

  @ApiProperty({ example: 12000, description: '원 단위 정수' })
  amount!: number;

  @ApiProperty({ example: '점심' })
  memo!: string;
}
