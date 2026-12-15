import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { TRANSACTION_TYPES } from '../../categories/categories.constants';
import { IsDateOnly } from '../../common/date-only.validators';
import { AMOUNT_MAX, AMOUNT_MIN, MEMO_MAX_LENGTH, MESSAGES } from '../transactions.constants';

/** 문자열이면 앞뒤 공백을 지웁니다. 문자열이 아니면 그대로 두어 검증에서 걸리게 합니다. */
export const trimString = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * 생성 요청 본문. 프론트 TransactionInput과 같은 모양입니다.
 * categoryId가 내 카테고리이고 type과 맞는지는 서비스에서 검사합니다(PATCH와 같은 규칙).
 */
export class CreateTransactionDto {
  @ApiProperty({ enum: TRANSACTION_TYPES, example: TransactionType.expense })
  @IsIn(TRANSACTION_TYPES, { message: MESSAGES.type })
  type!: TransactionType;

  @ApiProperty({ example: '2026-12-10', description: 'YYYY-MM-DD' })
  @IsDateOnly({ message: MESSAGES.date })
  date!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'type과 같은 유형의 내 카테고리 id (GET /api/categories). 아니면 400',
  })
  @IsUUID('all', { message: MESSAGES.categoryId })
  categoryId!: string;

  @ApiProperty({
    type: 'integer',
    example: 12000,
    minimum: AMOUNT_MIN,
    maximum: AMOUNT_MAX,
    description: '원 단위',
  })
  @IsInt({ message: MESSAGES.amountInt })
  @Min(AMOUNT_MIN, { message: MESSAGES.amountMin })
  @Max(AMOUNT_MAX, { message: MESSAGES.amountMax })
  amount!: number;

  @ApiProperty({
    required: false,
    default: '',
    maxLength: MEMO_MAX_LENGTH,
    example: '점심',
    description: '앞뒤 공백을 지우고 저장합니다',
  })
  @Transform(trimString)
  @IsString({ message: MESSAGES.memoString })
  @MaxLength(MEMO_MAX_LENGTH, { message: MESSAGES.memoMax })
  memo: string = '';
}
