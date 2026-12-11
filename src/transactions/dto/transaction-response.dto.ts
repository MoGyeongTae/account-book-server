import { ApiProperty } from '@nestjs/swagger';
import { TransactionCategory, TransactionType } from '@prisma/client';
import { ALL_CATEGORIES, TRANSACTION_TYPES } from '../../categories/categories.constants';

/** 프론트 Transaction 타입과 같은 필드입니다. */
export class TransactionResponseDto {
  @ApiProperty({
    example: '0b8e7c3e-2f1d-4c55-9a1e-6c1f2b3a4d5e',
    description:
      '저장된 내역은 UUID. 반복 규칙의 예정 항목(아직 저장되지 않은 발생분)은 "recurring:<ruleId>:<YYYY-MM>"이고, ' +
      '이 id로는 PATCH/DELETE /api/transactions/:id를 쓸 수 없습니다(400). /api/recurring/:ruleId/occurrences/:month를 쓰세요.',
  })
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

  @ApiProperty({
    example: false,
    description: '반복 규칙에서 나온 항목이면 true (예정 항목, 또는 수정해서 저장한 발생분)',
  })
  isRecurring!: boolean;

  @ApiProperty({ type: String, nullable: true, format: 'uuid', example: null })
  recurringRuleId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: '반복 규칙의 어느 달 발생분인지 (YYYY-MM)',
  })
  recurringMonth!: string | null;

  @ApiProperty({
    example: false,
    description: '아직 저장되지 않은 반복 예정 항목 중 날짜가 오늘(today) 뒤인 것만 true',
  })
  isUpcoming!: boolean;
}
