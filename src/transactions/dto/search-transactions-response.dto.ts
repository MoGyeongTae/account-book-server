import { ApiProperty } from '@nestjs/swagger';
import { TransactionResponseDto } from './transaction-response.dto';

/** 현재 page가 아니라 조건에 일치하는 전체 항목의 합계 */
export class SearchSummaryDto {
  @ApiProperty({ example: 62000, description: '지출 합계(원)' })
  expense!: number;

  @ApiProperty({ example: 3000000, description: '수입 합계(원)' })
  income!: number;

  @ApiProperty({ example: 2938000, description: 'income - expense' })
  balance!: number;

  @ApiProperty({ type: 'integer', example: 2 })
  expenseCount!: number;

  @ApiProperty({ type: 'integer', example: 1 })
  incomeCount!: number;
}

export class SearchTransactionsResponseDto {
  @ApiProperty({ type: [TransactionResponseDto] })
  items!: TransactionResponseDto[];

  @ApiProperty({ type: 'integer', example: 1 })
  page!: number;

  @ApiProperty({ type: 'integer', example: 50 })
  limit!: number;

  @ApiProperty({ type: 'integer', example: 3, description: '조건에 일치하는 전체 항목 수' })
  totalCount!: number;

  @ApiProperty({ example: false, description: '다음 page에 항목이 더 있으면 true' })
  hasMore!: boolean;

  @ApiProperty({ type: SearchSummaryDto, description: '조건에 일치하는 전체 항목 기준 합계' })
  summary!: SearchSummaryDto;
}
