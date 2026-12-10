import { ApiProperty } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { IsDateOnly, IsMonth } from '../../common/date-only.validators';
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
}
