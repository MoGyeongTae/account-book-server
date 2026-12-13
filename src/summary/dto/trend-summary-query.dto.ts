import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';
import { toIntegerQuery } from '../../common/query-integer';
import { MESSAGES } from '../../transactions/transactions.constants';
import { TREND_MONTHS_DEFAULT, TREND_MONTHS_MAX, TREND_MONTHS_MIN } from '../summary.constants';
import { MonthlySummaryQueryDto } from './monthly-summary-query.dto';

/** 2, 3, ..., 12 */
const TREND_MONTHS_ALLOWED = Array.from(
  { length: TREND_MONTHS_MAX - TREND_MONTHS_MIN + 1 },
  (_, index) => TREND_MONTHS_MIN + index,
);

/**
 * month(마지막 예산 월), includeUpcoming, includeRecurringExpense, includeRecurringIncome, today는
 * 월별 요약과 같은 규칙으로 검증합니다.
 */
export class TrendSummaryQueryDto extends MonthlySummaryQueryDto {
  @ApiProperty({
    required: false,
    type: 'integer',
    minimum: TREND_MONTHS_MIN,
    maximum: TREND_MONTHS_MAX,
    default: TREND_MONTHS_DEFAULT,
    description: `month로 끝나는 몇 개월을 볼지 (${TREND_MONTHS_MIN} ~ ${TREND_MONTHS_MAX} 정수)`,
  })
  @IsOptional()
  @Transform(toIntegerQuery)
  // 정수가 아니거나 범위 밖이면 메시지 하나로 400입니다.
  @IsIn(TREND_MONTHS_ALLOWED, { message: MESSAGES.months })
  months?: number;
}
