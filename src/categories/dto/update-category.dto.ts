import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, ValidateIf } from 'class-validator';
import {
  CATEGORY_COLORS,
  CATEGORY_MESSAGES,
  CATEGORY_NAME_MAX_LENGTH,
  CategoryColor,
} from '../categories.constants';
import { IsCategoryName, trimName } from './category-name.validator';

/** 필드를 빼면 그대로 두고, null을 보내면 400입니다. */
const present = (_: object, value: unknown): boolean => value !== undefined;

/** 보낸 필드만 바꿉니다. type은 바꿀 수 없습니다(보내면 400). */
export class UpdateCategoryDto {
  @ApiProperty({
    required: false,
    example: '외식',
    maxLength: CATEGORY_NAME_MAX_LENGTH,
    description: '앞뒤 공백을 지우고 1 ~ 12자. 같은 유형 안에서 겹치면 409',
  })
  @ValidateIf(present)
  @Transform(trimName)
  @IsCategoryName({ message: CATEGORY_MESSAGES.name })
  name?: string;

  @ApiProperty({ enum: CATEGORY_COLORS, required: false, example: 'ochre' })
  @ValidateIf(present)
  @IsIn(CATEGORY_COLORS, { message: CATEGORY_MESSAGES.color })
  color?: CategoryColor | undefined;
}
