import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { TRANSACTION_TYPES } from '../../categories/categories.constants';
import { IsDateOnly } from '../../common/date-only.validators';
import { AMOUNT_MAX, AMOUNT_MIN, MEMO_MAX_LENGTH, MESSAGES } from '../transactions.constants';
import { trimString } from './create-transaction.dto';

/** 필드를 빼면 그대로 두고, null을 보내면 400입니다. */
const present = (_: object, value: unknown): boolean => value !== undefined;

/**
 * 수정 요청 본문. 보낸 필드만 바꿉니다.
 * type이나 categoryId 중 하나만 보내도 기존 값과 합쳐서 조합을 검사합니다.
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

  @ApiProperty({
    required: false,
    format: 'uuid',
    description: 'type(보내지 않으면 기존 type)과 같은 유형의 내 카테고리 id',
  })
  @ValidateIf(present)
  @IsUUID('all', { message: MESSAGES.categoryId })
  categoryId?: string;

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
