import { ApiProperty } from '@nestjs/swagger';
import { BudgetPeriodDto } from './budget-period.dto';
import { BudgetResponseDto } from './budget-response.dto';

/** GET /api/budgets 응답: 예산과 그 달의 예산 기간 */
export class BudgetWithPeriodResponseDto extends BudgetResponseDto {
  @ApiProperty({ type: 'integer', example: 25, description: '사용자의 예산 시작일 (1 ~ 28)' })
  cycleStartDay!: number;

  @ApiProperty({ type: BudgetPeriodDto, description: '이 예산 월이 덮는 날짜 범위' })
  period!: BudgetPeriodDto;
}
