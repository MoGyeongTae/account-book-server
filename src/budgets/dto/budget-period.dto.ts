import { ApiProperty } from '@nestjs/swagger';

/** 예산 월이 실제로 덮는 날짜 범위 (양 끝 포함) */
export class BudgetPeriodDto {
  @ApiProperty({ example: '2026-11-25', description: '기간 첫날 (YYYY-MM-DD, 포함)' })
  from!: string;

  @ApiProperty({ example: '2026-12-24', description: '기간 마지막 날 (YYYY-MM-DD, 포함)' })
  to!: string;
}
