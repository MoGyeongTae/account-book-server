import { ApiProperty } from '@nestjs/swagger';

export class BudgetResponseDto {
  @ApiProperty({ example: '2026-12', description: '요청한 달 (YYYY-MM)' })
  month!: string;

  @ApiProperty({
    type: 'integer',
    nullable: true,
    example: 500000,
    description: '그 달에 적용되는 예산(원). 없으면 null',
  })
  amount!: number | null;

  @ApiProperty({
    example: false,
    description: 'true면 그 달 기록이 없어 이전 달(sourceMonth) 예산을 이어받은 것',
  })
  isInherited!: boolean;

  @ApiProperty({
    type: 'string',
    nullable: true,
    example: '2026-12',
    description: '예산이 정해진 달. 예산이 없으면 null',
  })
  sourceMonth!: string | null;
}
