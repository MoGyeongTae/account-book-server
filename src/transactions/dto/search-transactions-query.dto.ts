import { ApiProperty } from '@nestjs/swagger';
import { TransactionType } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { TRANSACTION_TYPES } from '../../categories/categories.constants';
import { IsDateOnly } from '../../common/date-only.validators';
import { toIntegerQuery } from '../../common/query-integer';
import {
  MESSAGES,
  SEARCH_CATEGORY_IDS_MAX,
  SEARCH_KINDS,
  SEARCH_LIMIT_DEFAULT,
  SEARCH_LIMIT_MAX,
  SEARCH_Q_MAX_LENGTH,
  SEARCH_RANGE_MAX_DAYS,
  SEARCH_SORTS,
} from '../transactions.constants';
import type { SearchKind, SearchSort } from '../transactions.constants';
import { trimString } from './create-transaction.dto';

/**
 * "a,b" 또는 반복 파라미터(["a", "b,c"])를 id 배열로 폅니다.
 * 예정 항목은 메모리에서 비교하므로 DB 값과 같게 소문자로 맞춥니다.
 * 빈 항목은 남겨 두어 UUID 검증에서 400이 나게 합니다.
 */
export const toIdListQuery = ({ value }: { value: unknown }): unknown => {
  const values: unknown[] = Array.isArray(value) ? value : [value];
  if (!values.every((item) => typeof item === 'string')) return value;
  return values.flatMap((item) => item.split(',')).map((id) => id.trim().toLowerCase());
};

/** from <= to와 기간 상한은 서비스에서 검사합니다(목록 조회와 같은 방식). */
export class SearchTransactionsQueryDto {
  @ApiProperty({ example: '2026-01-01', description: 'YYYY-MM-DD (포함)' })
  @IsDateOnly({ message: MESSAGES.searchFrom })
  from!: string;

  @ApiProperty({
    example: '2026-12-31',
    description: `YYYY-MM-DD (포함). 양 끝을 포함해 최대 ${SEARCH_RANGE_MAX_DAYS}일`,
  })
  @IsDateOnly({ message: MESSAGES.searchTo })
  to!: string;

  @ApiProperty({
    required: false,
    maxLength: SEARCH_Q_MAX_LENGTH,
    example: '점심',
    description:
      '메모 부분 일치(대소문자 무시). 앞뒤 공백을 지우고 비어 있으면 조건 없음. %, _, \\도 글자 그대로 찾습니다',
  })
  @IsOptional()
  @Transform(trimString)
  @IsString({ message: MESSAGES.searchQString })
  @MaxLength(SEARCH_Q_MAX_LENGTH, { message: MESSAGES.searchQMax })
  q?: string;

  @ApiProperty({ required: false, enum: TRANSACTION_TYPES })
  @IsOptional()
  @IsIn(TRANSACTION_TYPES, { message: MESSAGES.type })
  type?: TransactionType;

  @ApiProperty({
    required: false,
    enum: SEARCH_KINDS,
    description:
      'single: 정기도 할부도 아닌 일반 내역, ' +
      'recurring: 정기 내역(isRecurring: true). 반복 규칙에서 계산한 항목(id "recurring:...")과 수정해서 저장한 발생분(id UUID)을 함께 줍니다, ' +
      'installment: 할부 회차. 모든 항목은 셋 중 정확히 하나에 들어갑니다',
  })
  @IsOptional()
  @IsIn(SEARCH_KINDS, { message: MESSAGES.searchKind })
  kind?: SearchKind;

  @ApiProperty({
    required: false,
    type: [String],
    format: 'uuid',
    maxItems: SEARCH_CATEGORY_IDS_MAX,
    description: `카테고리 id. 쉼표로 구분하거나 파라미터를 반복합니다(최대 ${SEARCH_CATEGORY_IDS_MAX}개). 하나라도 같으면 일치`,
  })
  @IsOptional()
  @Transform(toIdListQuery)
  @IsArray({ message: MESSAGES.searchCategoryIds })
  @ArrayMaxSize(SEARCH_CATEGORY_IDS_MAX, { message: MESSAGES.searchCategoryIdsMax })
  @IsUUID('all', { each: true, message: MESSAGES.searchCategoryIds })
  categoryIds?: string[];

  @ApiProperty({
    required: false,
    enum: SEARCH_SORTS,
    default: 'date_desc',
    description: '값이 같으면 amount_*는 날짜, 그다음 id를 같은 방향으로 비교합니다',
  })
  @IsOptional()
  @IsIn(SEARCH_SORTS, { message: MESSAGES.searchSort })
  sort?: SearchSort;

  @ApiProperty({ required: false, type: 'integer', minimum: 1, default: 1 })
  @IsOptional()
  @Transform(toIntegerQuery)
  @IsInt({ message: MESSAGES.searchPage })
  @Min(1, { message: MESSAGES.searchPage })
  page?: number;

  @ApiProperty({
    required: false,
    type: 'integer',
    minimum: 1,
    maximum: SEARCH_LIMIT_MAX,
    default: SEARCH_LIMIT_DEFAULT,
  })
  @IsOptional()
  @Transform(toIntegerQuery)
  @IsInt({ message: MESSAGES.searchLimit })
  @Min(1, { message: MESSAGES.searchLimit })
  @Max(SEARCH_LIMIT_MAX, { message: MESSAGES.searchLimit })
  limit?: number;
}
