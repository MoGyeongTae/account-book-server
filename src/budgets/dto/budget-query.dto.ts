import { ApiProperty } from '@nestjs/swagger';
import { IsMonth } from '../../common/date-only.validators';
import { BUDGET_MESSAGES } from '../budgets.constants';

export class BudgetQueryDto {
  @ApiProperty({ example: '2026-12', description: 'YYYY-MM' })
  @IsMonth({ message: BUDGET_MESSAGES.month })
  month!: string;
}
