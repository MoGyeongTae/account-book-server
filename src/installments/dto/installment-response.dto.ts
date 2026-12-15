import { ApiProperty } from '@nestjs/swagger';
import { CategoryRefDto } from '../../categories/dto/category-ref.dto';
import { TransactionResponseDto } from '../../transactions/dto/transaction-response.dto';

const STATUSES = ['active', 'matured', 'settled'] as const;

/** 남은 회차 하나 */
export class InstallmentPaymentDto {
  @ApiProperty({ format: 'uuid', description: '회차 내역 id (/api/transactions의 id)' })
  id!: string;

  @ApiProperty({ type: 'integer', example: 2, description: '회차 (1 ~ 36)' })
  index!: number;

  @ApiProperty({ example: '2027-01-15', description: 'YYYY-MM-DD' })
  date!: string;

  @ApiProperty({ example: 100000 })
  amount!: number;
}

/** 할부 계획 요약 */
export class InstallmentPlanResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid', description: '지출 카테고리 id (category.id와 같음)' })
  categoryId!: string;

  @ApiProperty({ type: CategoryRefDto, description: '카테고리 이름과 색' })
  category!: CategoryRefDto;

  @ApiProperty({ example: '노트북' })
  memo!: string;

  @ApiProperty({ example: 1200000, description: '원 단위 총액' })
  totalAmount!: number;

  @ApiProperty({ type: 'integer', example: 12, description: '할부 개월 수 (2 ~ 36)' })
  totalMonths!: number;

  @ApiProperty({ example: '2026-12-15', description: '1회차 날짜 YYYY-MM-DD' })
  startDate!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2027-11-15',
    description: '연결된 회차 내역 중 가장 늦은 날짜. 내역이 하나도 없으면 null',
  })
  endDate!: string | null;

  @ApiProperty({
    enum: STATUSES,
    example: 'active',
    description:
      'active: 남은 회차가 있음, matured: 남은 회차 없이 만기, settled: 선결제로 완납(settledAt 있음)',
  })
  status!: (typeof STATUSES)[number];

  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date-time',
    example: null,
    description: '선결제로 남은 회차를 모두 낸 시각',
  })
  settledAt!: string | null;

  @ApiProperty({
    type: 'integer',
    example: 1,
    description:
      '낸 회차 수(날짜가 today 이전(포함)이거나 선결제한 회차, 합친 내역은 덮는 회차 수만큼)',
  })
  paidCount!: number;

  @ApiProperty({ example: 100000, description: '낸 회차 금액 합계' })
  paidAmount!: number;

  @ApiProperty({ type: 'integer', example: 11, description: '남은 회차 수' })
  remainingCount!: number;

  @ApiProperty({ example: 1100000, description: '남은 회차 금액 합계' })
  remainingAmount!: number;

  @ApiProperty({
    type: InstallmentPaymentDto,
    nullable: true,
    description: '가장 이른 남은 회차. 없으면 null',
  })
  nextPayment!: InstallmentPaymentDto | null;

  @ApiProperty({
    type: [InstallmentPaymentDto],
    description: '남은 회차 (회차 오름차순). 선결제 범위 미리보기에 씁니다',
  })
  unpaidInstallments!: InstallmentPaymentDto[];
}

export class InstallmentSummaryDto {
  @ApiProperty({ type: 'integer', example: 2, description: 'active 계획 수' })
  activeCount!: number;

  @ApiProperty({ type: 'integer', example: 1, description: 'matured + settled 계획 수' })
  completedCount!: number;

  @ApiProperty({ example: 150000, description: 'today가 속한 달(YYYY-MM)의 할부 회차 내역 합계' })
  thisMonthTotal!: number;

  @ApiProperty({ example: 1650000, description: 'active 계획의 remainingAmount 합계' })
  totalRemainingAmount!: number;
}

export class InstallmentTimelineMonthDto {
  @ApiProperty({ example: '2026-12', description: 'YYYY-MM' })
  month!: string;

  @ApiProperty({ example: 150000, description: '그 달 할부 회차 내역 합계' })
  amount!: number;
}

export class InstallmentListResponseDto {
  @ApiProperty({ example: '2026-12-15', description: '계산에 쓴 기준 날짜' })
  today!: string;

  @ApiProperty({ type: InstallmentSummaryDto })
  summary!: InstallmentSummaryDto;

  @ApiProperty({
    type: [InstallmentTimelineMonthDto],
    description: 'today가 속한 달부터 6개월, 달마다 할부 회차 내역 합계',
  })
  timeline!: InstallmentTimelineMonthDto[];

  @ApiProperty({
    type: [InstallmentPlanResponseDto],
    description: '진행 중(active). 다음 결제일 오름차순, 같으면 최근에 만든 순서',
  })
  active!: InstallmentPlanResponseDto[];

  @ApiProperty({
    type: [InstallmentPlanResponseDto],
    description:
      '끝난 것(matured, settled). 마지막 날짜(endDate) 내림차순, 같으면 최근에 만든 순서',
  })
  completed!: InstallmentPlanResponseDto[];
}

export class PrepayInstallmentResponseDto {
  @ApiProperty({ type: InstallmentPlanResponseDto, description: '선결제 뒤 계획 요약' })
  plan!: InstallmentPlanResponseDto;

  @ApiProperty({
    type: TransactionResponseDto,
    description: '선결제 내역 (isPrepaid: true. 여러 회차면 installmentEndIndex가 마지막 회차)',
  })
  transaction!: TransactionResponseDto;
}
