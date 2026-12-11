import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import {
  BUDGET_CYCLE_START_DAY_DEFAULT,
  BUDGET_CYCLE_START_DAY_MAX,
  BUDGET_CYCLE_START_DAY_MIN,
} from '../../common/date-only';
import { BUDGET_MESSAGES } from '../budgets.constants';

const CYCLE_START_DAY_PROPERTY = {
  type: 'integer',
  example: 25,
  minimum: BUDGET_CYCLE_START_DAY_MIN,
  maximum: BUDGET_CYCLE_START_DAY_MAX,
  default: BUDGET_CYCLE_START_DAY_DEFAULT,
  description:
    '예산 월이 시작하는 날. 1이면 매월 1일 ~ 말일, 25면 전달 25일 ~ 그 달 24일이 그 달의 예산 기간입니다.',
} as const;

/** PUT /api/budgets/settings 본문 */
export class UpdateBudgetSettingsDto {
  @ApiProperty(CYCLE_START_DAY_PROPERTY)
  @IsInt({ message: BUDGET_MESSAGES.cycleStartDay })
  @Min(BUDGET_CYCLE_START_DAY_MIN, { message: BUDGET_MESSAGES.cycleStartDay })
  @Max(BUDGET_CYCLE_START_DAY_MAX, { message: BUDGET_MESSAGES.cycleStartDay })
  cycleStartDay!: number;
}

export class BudgetSettingsResponseDto {
  @ApiProperty(CYCLE_START_DAY_PROPERTY)
  cycleStartDay!: number;
}
