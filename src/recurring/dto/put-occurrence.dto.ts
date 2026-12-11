import { ApiProperty } from '@nestjs/swagger';
import { TransactionCategory } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { ALL_CATEGORIES } from '../../categories/categories.constants';
import { IsDateOnly } from '../../common/date-only.validators';
import { trimString } from '../../transactions/dto/create-transaction.dto';
import {
  AMOUNT_MAX,
  AMOUNT_MIN,
  MEMO_MAX_LENGTH,
  MESSAGES,
} from '../../transactions/transactions.constants';

const present = (_: object, value: unknown): boolean => value !== undefined;

/**
 * 반복 규칙 한 달 발생분 수정(저장) 요청 본문. 모든 필드가 선택입니다.
 * 뺀 필드는 이미 저장한 발생분이 있으면 그 값, 없으면 규칙의 값(date는 그 달의 반복일)을 씁니다.
 * type은 규칙의 type을 따르고, category는 그 type에 맞아야 합니다.
 */
export class PutOccurrenceDto {
  @ApiProperty({ type: 'integer', required: false, minimum: AMOUNT_MIN, maximum: AMOUNT_MAX })
  @ValidateIf(present)
  @IsInt({ message: MESSAGES.amountInt })
  @Min(AMOUNT_MIN, { message: MESSAGES.amountMin })
  @Max(AMOUNT_MAX, { message: MESSAGES.amountMax })
  amount?: number;

  @ApiProperty({ required: false, maxLength: MEMO_MAX_LENGTH })
  @ValidateIf(present)
  @Transform(trimString)
  @IsString({ message: MESSAGES.memoString })
  @MaxLength(MEMO_MAX_LENGTH, { message: MESSAGES.memoMax })
  memo?: string;

  @ApiProperty({
    required: false,
    example: '2026-12-11',
    description: 'YYYY-MM-DD. 경로의 :month 안의 날짜여야 합니다',
  })
  @ValidateIf(present)
  @IsDateOnly({ message: MESSAGES.date })
  date?: string;

  @ApiProperty({
    enum: ALL_CATEGORIES,
    required: false,
    description: '규칙의 type에 맞는 카테고리',
  })
  @ValidateIf(present)
  @IsIn(ALL_CATEGORIES, { message: MESSAGES.category })
  category?: TransactionCategory;
}
