import { Category, TransactionType } from '@prisma/client';
import { CategoryRef } from './category-ref';

/** 단위 테스트용 카테고리. 기본 카테고리와 같은 이름·색·순서입니다(빌드에서 빠집니다: tsconfig.build.json). */
const fixture = (
  n: number,
  type: TransactionType,
  name: string,
  color: string,
  sortOrder: number,
): Category => ({
  id: `c0000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  userId: '11111111-1111-4111-8111-111111111111',
  type,
  name,
  color,
  sortOrder,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
});

export const CATEGORY_FIXTURES = {
  FOOD: fixture(1, 'expense', '식비', 'coral', 0),
  TRANSPORT: fixture(2, 'expense', '교통', 'steel', 1),
  SHOPPING: fixture(3, 'expense', '쇼핑', 'amber', 2),
  SUBSCRIPTION: fixture(4, 'expense', '구독', 'plum', 3),
  MEDICAL: fixture(5, 'expense', '의료', 'sage', 4),
  SALARY: fixture(6, 'income', '급여', 'teal', 0),
  SIDE_INCOME: fixture(7, 'income', '부수입', 'sage', 1),
  INTEREST: fixture(8, 'income', '이자', 'steel', 2),
  ALLOWANCE: fixture(9, 'income', '용돈', 'amber', 3),
  REFUND: fixture(10, 'income', '환급', 'indigo', 4),
} as const satisfies Record<string, Category>;

export type CategoryFixtureCode = keyof typeof CATEGORY_FIXTURES;

/** 응답·include에 들어가는 { id, name, color } */
export function refOf(code: CategoryFixtureCode): CategoryRef {
  const { id, name, color } = CATEGORY_FIXTURES[code];
  return { id, name, color };
}

/** categoryId와 category를 함께 채울 때 */
export function withCategory(code: CategoryFixtureCode): {
  categoryId: string;
  category: CategoryRef;
} {
  return { categoryId: CATEGORY_FIXTURES[code].id, category: refOf(code) };
}

/** prisma.category.findFirst({ where: { id, userId } }) 흉내. 다른 userId나 없는 id면 null입니다. */
export function findFirstCategoryMock(): jest.Mock {
  const byId = new Map<string, Category>(
    Object.values(CATEGORY_FIXTURES).map((category) => [category.id, category]),
  );
  return jest.fn(({ where }: { where: { id: string; userId: string } }) => {
    const category = byId.get(where.id);
    return Promise.resolve(category && category.userId === where.userId ? category : null);
  });
}

/** 요약 byCategory 항목의 카테고리 필드 */
export function summaryCategoryOf(code: CategoryFixtureCode): {
  categoryId: string;
  categoryName: string;
  categoryColor: string;
} {
  const { id, name, color } = CATEGORY_FIXTURES[code];
  return { categoryId: id, categoryName: name, categoryColor: color };
}

/** prisma.category.findMany 흉내: 모든 카테고리 */
export function findManyCategoriesMock(): jest.Mock {
  return jest.fn().mockResolvedValue(Object.values(CATEGORY_FIXTURES));
}
