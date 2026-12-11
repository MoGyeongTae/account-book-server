import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional } from 'class-validator';
import { IsDateOnly, IsMonth } from '../../common/date-only.validators';
import { toBooleanQuery } from '../../common/query-boolean';
import { MESSAGES } from '../../transactions/transactions.constants';

export class MonthlySummaryQueryDto {
  @ApiProperty({ example: '2026-12', description: 'YYYY-MM' })
  @IsMonth({ message: MESSAGES.month })
  month!: string;

  @ApiProperty({
    required: false,
    type: Boolean,
    default: true,
    description:
      'false면 오늘 이후의 반복 예정 항목(isUpcoming: true)을 incomeTotal, expenseTotal, balance, byCategory, byDate에서 뺍니다',
  })
  @IsOptional()
  @Transform(toBooleanQuery)
  @IsBoolean({ message: MESSAGES.includeUpcoming })
  includeUpcoming?: boolean;

  @ApiProperty({
    required: false,
    example: '2026-12-11',
    description: 'isUpcoming 판단 기준 날짜 YYYY-MM-DD. 기본값은 한국 시간(KST) 오늘',
  })
  @IsOptional()
  @IsDateOnly({ message: MESSAGES.today })
  today?: string;
}
