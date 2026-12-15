import { ApiProperty } from '@nestjs/swagger';
import { CATEGORY_COLORS } from '../categories.constants';

/** 거래·반복·할부 응답에 붙는 카테고리 요약 */
export class CategoryRefDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: '식비' })
  name!: string;

  @ApiProperty({ enum: CATEGORY_COLORS, example: 'coral', description: '색상 프리셋 키' })
  color!: string;
}
