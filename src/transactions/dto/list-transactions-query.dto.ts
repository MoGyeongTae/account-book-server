import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { IsDateOnly, IsMonth } from '../../common/date-only.validators';
import { toBooleanQuery } from '../../common/query-boolean';
import { MESSAGES } from '../transactions.constants';

/** month 하나, 또는 from과 to를 함께 보냅니다. 조합 규칙은 서비스에서 검사합니다. */
export class ListTransactionsQueryDto {
  @ApiProperty({
    required: false,
    example: '2026-12',
    description: 'YYYY-MM. from/to와 함께 쓸 수 없습니다',
  })
  @IsOptional()
  @IsMonth({ message: MESSAGES.month })
  month?: string;

  @ApiProperty({ required: false, example: '2026-12-01', description: 'YYYY-MM-DD (포함)' })
  @IsOptional()
  @IsDateOnly({ message: MESSAGES.date })
  from?: string;

  @ApiProperty({
    required: false,
    example: '2026-12-31',
    description: 'YYYY-MM-DD (포함). from부터 최대 1년',
  })
  @IsOptional()
  @IsDateOnly({ message: MESSAGES.date })
  to?: string;

  @ApiProperty({
    required: false,
    type: Boolean,
    default: true,
    description:
      'false면 오늘 이후의 반복 예정 항목(isUpcoming: true)을 빼고 돌려줍니다. 수정해서 저장한 발생분은 날짜와 관계없이 들어갑니다',
  })
  @IsOptional()
  @Transform(toBooleanQuery)
  @IsBoolean({ message: MESSAGES.includeUpcoming })
  includeUpcoming?: boolean;

  @ApiProperty({
    required: false,
    type: Boolean,
    default: true,
    description:
      'false면 반복 지출(isRecurring: true, type expense)을 날짜(지난 날, 오늘, 예정)와 관계없이 모두 빼고 돌려줍니다. 수정해서 저장한 발생분도 빠집니다. 할부 회차 내역(installmentPlanId 있음)은 반복 항목이 아니므로 항상 들어갑니다',
  })
  @IsOptional()
  @Transform(toBooleanQuery)
  @IsBoolean({ message: MESSAGES.includeRecurringExpense })
  includeRecurringExpense?: boolean;

  @ApiProperty({
    required: false,
    type: Boolean,
    default: true,
    description:
      'false면 반복 수입(isRecurring: true, type income)을 날짜(지난 날, 오늘, 예정)와 관계없이 모두 빼고 돌려줍니다. 수정해서 저장한 발생분도 빠집니다',
  })
  @IsOptional()
  @Transform(toBooleanQuery)
  @IsBoolean({ message: MESSAGES.includeRecurringIncome })
  includeRecurringIncome?: boolean;

  @ApiProperty({
    required: false,
    example: '2026-12-11',
    description: 'isUpcoming 판단 기준 날짜 YYYY-MM-DD. 기본값은 한국 시간(KST) 오늘',
  })
  @IsOptional()
  @IsDateOnly({ message: MESSAGES.today })
  today?: string;
}
