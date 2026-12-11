import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min, ValidateIf } from 'class-validator';
import { BUDGET_AMOUNT_MAX, BUDGET_AMOUNT_MIN, BUDGET_MESSAGES } from '../budgets.constants';

/** PUT /api/budgets/:month 본문. amount는 꼭 보내야 하고, null이면 그 달부터 예산을 해제합니다. */
export class SetBudgetDto {
  @ApiProperty({
    type: 'integer',
    nullable: true,
    example: 500000,
    minimum: BUDGET_AMOUNT_MIN,
    maximum: BUDGET_AMOUNT_MAX,
    description: '원 단위. null이면 그 달부터 예산 없음(이후 달에도 이월되지 않음)',
  })
  // null만 검사를 건너뜁니다. 빠졌거나(undefined) 숫자가 아니면 IsInt에서 400입니다.
  @ValidateIf((dto: SetBudgetDto) => dto.amount !== null)
  @IsInt({ message: BUDGET_MESSAGES.amountInt })
  @Min(BUDGET_AMOUNT_MIN, { message: BUDGET_MESSAGES.amountMin })
  @Max(BUDGET_AMOUNT_MAX, { message: BUDGET_MESSAGES.amountMax })
  amount!: number | null;
}
