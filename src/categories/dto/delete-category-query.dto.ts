import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { CATEGORY_MESSAGES } from '../categories.constants';

export class DeleteCategoryQueryDto {
  @ApiProperty({
    required: false,
    format: 'uuid',
    description:
      '지울 카테고리를 쓰는 거래·반복·할부를 옮길 카테고리. 같은 유형의 다른 내 카테고리여야 합니다. ' +
      '쓰는 항목이 있으면 필수입니다',
  })
  @IsOptional()
  @IsUUID('all', { message: CATEGORY_MESSAGES.replacementId })
  replacementCategoryId?: string;
}
