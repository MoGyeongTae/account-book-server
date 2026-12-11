import { ApiProperty } from '@nestjs/swagger';
import { TransactionCategory, TransactionType } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { ALL_CATEGORIES, TRANSACTION_TYPES } from '../../categories/categories.constants';
import { IsMonth } from '../../common/date-only.validators';
import { trimString } from '../../transactions/dto/create-transaction.dto';
import {
  AMOUNT_MAX,
  AMOUNT_MIN,
  MEMO_MAX_LENGTH,
  MESSAGES,
} from '../../transactions/transactions.constants';
import { DAY_OF_MONTH_MAX, DAY_OF_MONTH_MIN, RECURRING_MESSAGES } from '../recurring.constants';

/**
 * 반복 규칙 생성 요청 본문.
 * type과 category 조합, endMonth >= startMonth는 서비스에서 검사합니다(PATCH와 같은 규칙).
 */
export class CreateRecurringRuleDto {
  @ApiProperty({ enum: TRANSACTION_TYPES, example: TransactionType.income })
  @IsIn(TRANSACTION_TYPES, { message: MESSAGES.type })
  type!: TransactionType;

  @ApiProperty({
    enum: ALL_CATEGORIES,
    example: TransactionCategory.SALARY,
    description: 'type에 맞는 카테고리 (GET /api/categories 참고)',
  })
  @IsIn(ALL_CATEGORIES, { message: MESSAGES.category })
  category!: TransactionCategory;

  @ApiProperty({
    type: 'integer',
    example: 1200000,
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
    example: '월급',
    description: '앞뒤 공백을 지우고 저장합니다',
  })
  @Transform(trimString)
  @IsString({ message: MESSAGES.memoString })
  @MaxLength(MEMO_MAX_LENGTH, { message: MESSAGES.memoMax })
  memo: string = '';

  @ApiProperty({
    type: 'integer',
    example: 10,
    minimum: DAY_OF_MONTH_MIN,
    maximum: DAY_OF_MONTH_MAX,
    description: '매달 이 날짜. 그 달에 없는 날이면 말일 (31 → 4월 30일, 2월 28/29일)',
  })
  @IsInt({ message: RECURRING_MESSAGES.dayOfMonth })
  @Min(DAY_OF_MONTH_MIN, { message: RECURRING_MESSAGES.dayOfMonth })
  @Max(DAY_OF_MONTH_MAX, { message: RECURRING_MESSAGES.dayOfMonth })
  dayOfMonth!: number;

  @ApiProperty({
    required: false,
    example: '2026-12',
    description: '첫 달 YYYY-MM (포함). 빼면 한국 시간(KST) 이번 달',
  })
  @IsOptional()
  @IsMonth({ message: RECURRING_MESSAGES.startMonth })
  startMonth?: string;

  @ApiProperty({
    required: false,
    type: String,
    nullable: true,
    example: null,
    description: '마지막 달 YYYY-MM (포함). 빼거나 null이면 끝없이 반복. startMonth보다 빠르면 400',
  })
  @ValidateIf((_: object, value: unknown) => value !== undefined && value !== null)
  @IsMonth({ message: RECURRING_MESSAGES.endMonth })
  endMonth?: string | null;
}
