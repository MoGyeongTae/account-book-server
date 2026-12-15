import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { TRANSACTION_TYPES } from '../../categories/categories.constants';
import { CategoryRefDto } from '../../categories/dto/category-ref.dto';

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

  @ApiProperty({ format: 'uuid', description: '카테고리 id (category.id와 같음)' })
  categoryId!: string;

  @ApiProperty({ type: CategoryRefDto, description: '카테고리 이름과 색' })
  category!: CategoryRefDto;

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

  @ApiProperty({
    type: String,
    nullable: true,
    format: 'uuid',
    example: null,
    description:
      '무이자 할부 회차 내역이면 그 할부 계획 id (/api/installments). 일반 내역과 반복 항목은 null',
  })
  installmentPlanId!: string | null;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    example: null,
    description: '할부 회차 (1 ~ 36). 선결제로 여러 회차를 합친 내역이면 첫 회차',
  })
  installmentIndex!: number | null;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    example: null,
    description: '선결제로 여러 회차를 합친 내역의 마지막 회차. 한 회차짜리면 null',
  })
  installmentEndIndex!: number | null;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    example: null,
    description: '할부 계획의 총 개월 수 (2 ~ 36). 일반 내역과 반복 항목은 null',
  })
  installmentTotalMonths!: number | null;

  @ApiProperty({
    example: false,
    description: '선결제로 미리 낸 할부 회차면 true. 일반 내역과 반복 항목은 false',
  })
  isPrepaid!: boolean;
}
