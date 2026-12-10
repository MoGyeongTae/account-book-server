import { ApiProperty } from '@nestjs/swagger';
import { IsMonth } from '../../common/date-only.validators';
import { MESSAGES } from '../../transactions/transactions.constants';

export class MonthlySummaryQueryDto {
  @ApiProperty({ example: '2026-12', description: 'YYYY-MM' })
  @IsMonth({ message: MESSAGES.month })
  month!: string;
}
