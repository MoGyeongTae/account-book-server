import { ApiProperty } from '@nestjs/swagger';
import { TransactionCategory, TransactionType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { ALL_CATEGORIES, TRANSACTION_TYPES } from '../../categories/categories.constants';
import { IsDateOnly } from '../../common/date-only.validators';
import { AMOUNT_MAX, AMOUNT_MIN, MEMO_MAX_LENGTH, MESSAGES } from '../transactions.constants';
import { trimString } from './create-transaction.dto';

/** 필드를 빼면 그대로 두고, null을 보내면 400입니다. */
const present = (_: object, value: unknown): boolean => value !== undefined;

/**
 * 수정 요청 본문. 보낸 필드만 바꿉니다.
 * type이나 category 중 하나만 보내도 기존 값과 합쳐서 조합을 검사합니다.
 */
export class UpdateTransactionDto {
  @ApiProperty({ enum: TRANSACTION_TYPES, required: false })
  @ValidateIf(present)
  @IsIn(TRANSACTION_TYPES, { message: MESSAGES.type })
  type?: TransactionType;

  @ApiProperty({ required: false, example: '2026-12-10', description: 'YYYY-MM-DD' })
  @ValidateIf(present)
  @IsDateOnly({ message: MESSAGES.date })
  date?: string;

  @ApiProperty({ enum: ALL_CATEGORIES, required: false })
  @ValidateIf(present)
  @IsIn(ALL_CATEGORIES, { message: MESSAGES.category })
  category?: TransactionCategory;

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
}
