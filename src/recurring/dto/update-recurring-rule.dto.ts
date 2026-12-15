import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { TRANSACTION_TYPES } from '../../categories/categories.constants';
import { IsMonth } from '../../common/date-only.validators';
import { trimString } from '../../transactions/dto/create-transaction.dto';
import {
  AMOUNT_MAX,
  AMOUNT_MIN,
  MEMO_MAX_LENGTH,
  MESSAGES,
} from '../../transactions/transactions.constants';
import { DAY_OF_MONTH_MAX, DAY_OF_MONTH_MIN, RECURRING_MESSAGES } from '../recurring.constants';

/** 필드를 빼면 그대로 두고, null을 보내면 400입니다(endMonth만 null 허용). */
const present = (_: object, value: unknown): boolean => value !== undefined;

/**
 * 반복 규칙 수정 요청 본문. 보낸 필드만 바꿉니다.
 * type/categoryId, startMonth/endMonth 중 하나만 보내도 기존 값과 합쳐 검사합니다.
 * 바꾼 내용은 아직 저장(수정)하지도 건너뛰지도 않은 모든 달(지난 달 포함)에 적용됩니다.
 */
export class UpdateRecurringRuleDto {
  @ApiProperty({ enum: TRANSACTION_TYPES, required: false })
  @ValidateIf(present)
  @IsIn(TRANSACTION_TYPES, { message: MESSAGES.type })
  type?: TransactionType;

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

  @ApiProperty({
    type: 'integer',
    required: false,
    minimum: DAY_OF_MONTH_MIN,
    maximum: DAY_OF_MONTH_MAX,
  })
  @ValidateIf(present)
  @IsInt({ message: RECURRING_MESSAGES.dayOfMonth })
  @Min(DAY_OF_MONTH_MIN, { message: RECURRING_MESSAGES.dayOfMonth })
  @Max(DAY_OF_MONTH_MAX, { message: RECURRING_MESSAGES.dayOfMonth })
  dayOfMonth?: number;

  @ApiProperty({ required: false, example: '2026-12', description: 'YYYY-MM' })
  @ValidateIf(present)
  @IsMonth({ message: RECURRING_MESSAGES.startMonth })
  startMonth?: string;

  @ApiProperty({
    required: false,
    type: String,
    nullable: true,
    example: '2027-06',
    description: 'YYYY-MM. null을 보내면 끝없이 반복합니다',
  })
  @ValidateIf((_: object, value: unknown) => value !== undefined && value !== null)
  @IsMonth({ message: RECURRING_MESSAGES.endMonth })
  endMonth?: string | null;

  @ApiProperty({ required: false, description: 'false면 예정 항목을 만들지 않습니다(일시 중지)' })
  @ValidateIf(present)
  @IsBoolean({ message: RECURRING_MESSAGES.isActive })
  isActive?: boolean;
}
