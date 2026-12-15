import { BadRequestException } from '@nestjs/common';
import { Category, Prisma, TransactionType } from '@prisma/client';
import { CATEGORY_MESSAGES, CATEGORY_TYPE_MISMATCH_MESSAGE } from './categories.constants';
import { CategoryRefDto } from './dto/category-ref.dto';

/** 응답에 넣을 카테고리 필드. 거래·반복·할부를 읽을 때 include로 함께 읽습니다. */
export const CATEGORY_REF_SELECT = {
  id: true,
  name: true,
  color: true,
} as const satisfies Prisma.CategorySelect;

export const CATEGORY_REF_INCLUDE = {
  category: { select: CATEGORY_REF_SELECT },
} as const;

export type CategoryRef = Pick<Category, 'id' | 'name' | 'color'>;

export function toCategoryRef(category: CategoryRef): CategoryRefDto {
  return { id: category.id, name: category.name, color: category.color };
}

type CategoryReader = { category: Pick<Prisma.CategoryDelegate, 'findFirst'> };

/**
 * 요청의 categoryId가 이 사용자의 카테고리이고 type과 맞는지 확인합니다.
 * 없거나 다른 사람의 카테고리면 400(categoryNotFound), type이 다르면 400(mismatchMessage)입니다.
 */
export async function findCategoryForType(
  prisma: CategoryReader,
  userId: string,
  categoryId: string,
  type: TransactionType,
  mismatchMessage: string = CATEGORY_TYPE_MISMATCH_MESSAGE,
): Promise<Category> {
  const category = await prisma.category.findFirst({ where: { id: categoryId, userId } });
  if (!category) {
    throw new BadRequestException(CATEGORY_MESSAGES.categoryNotFound);
  }
  if (category.type !== type) {
    throw new BadRequestException(mismatchMessage);
  }
  return category;
}
