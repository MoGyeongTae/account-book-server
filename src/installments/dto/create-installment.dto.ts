import { ApiProperty } from '@nestjs/swagger';
import { TransactionCategory } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsString, Max, MaxLength, Min } from 'class-validator';
import { EXPENSE_CATEGORIES } from '../../categories/categories.constants';
import { IsDateOnly } from '../../common/date-only.validators';
import { trimString } from '../../transactions/dto/create-transaction.dto';
import { MEMO_MAX_LENGTH, MESSAGES } from '../../transactions/transactions.constants';
import {
  INSTALLMENT_AMOUNT_MAX,
  INSTALLMENT_AMOUNT_MIN,
  INSTALLMENT_MESSAGES,
  INSTALLMENT_MONTHS_MAX,
  INSTALLMENT_MONTHS_MIN,
} from '../installments.constants';

/** 무이자 할부 생성 요청 본문. totalAmount >= totalMonths는 서비스에서 검사합니다. */
export class CreateInstallmentDto {
  @ApiProperty({
    enum: EXPENSE_CATEGORIES,
    example: TransactionCategory.SHOPPING,
    description: '지출 카테고리만 받습니다',
  })
  @IsIn(EXPENSE_CATEGORIES, { message: INSTALLMENT_MESSAGES.category })
  category!: TransactionCategory;

  @ApiProperty({
    type: 'integer',
    example: 1200000,
    minimum: INSTALLMENT_AMOUNT_MIN,
    maximum: INSTALLMENT_AMOUNT_MAX,
    description: '원 단위 총액. totalMonths 이상이어야 합니다',
  })
  @IsInt({ message: INSTALLMENT_MESSAGES.totalAmountInt })
  @Min(INSTALLMENT_AMOUNT_MIN, { message: INSTALLMENT_MESSAGES.totalAmountMin })
  @Max(INSTALLMENT_AMOUNT_MAX, { message: INSTALLMENT_MESSAGES.totalAmountMax })
  totalAmount!: number;

  @ApiProperty({
    type: 'integer',
    example: 12,
    minimum: INSTALLMENT_MONTHS_MIN,
    maximum: INSTALLMENT_MONTHS_MAX,
    description: '할부 개월 수',
  })
  @IsInt({ message: INSTALLMENT_MESSAGES.totalMonths })
  @Min(INSTALLMENT_MONTHS_MIN, { message: INSTALLMENT_MESSAGES.totalMonths })
  @Max(INSTALLMENT_MONTHS_MAX, { message: INSTALLMENT_MESSAGES.totalMonths })
  totalMonths!: number;

  @ApiProperty({
    example: '2026-12-15',
    description: '1회차 날짜 YYYY-MM-DD. 다음 회차는 매달 같은 날(그 달에 없으면 말일)',
  })
  @IsDateOnly({ message: INSTALLMENT_MESSAGES.startDate })
  startDate!: string;

  @ApiProperty({
    required: false,
    default: '',
    maxLength: MEMO_MAX_LENGTH,
    example: '노트북',
    description: '앞뒤 공백을 지우고 저장합니다. 회차 내역의 메모에도 그대로 들어갑니다',
  })
  @Transform(trimString)
  @IsString({ message: MESSAGES.memoString })
  @MaxLength(MEMO_MAX_LENGTH, { message: MESSAGES.memoMax })
  memo: string = '';
}
