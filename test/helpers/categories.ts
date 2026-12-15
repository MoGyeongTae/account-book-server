import request from 'supertest';
import { App } from 'supertest/types';

/**
 * 기본 카테고리(가입 시 시드)를 옛 enum 코드로 부르기 위한 e2e 도우미.
 * 사용자마다 카테고리 id가 다르므로 토큰별로 GET /api/categories를 읽어 코드 → id를 기억합니다.
 */
export const DEFAULT_CATEGORY_CODES = {
  FOOD: { type: 'expense', name: '식비', color: 'coral' },
  TRANSPORT: { type: 'expense', name: '교통', color: 'steel' },
  SHOPPING: { type: 'expense', name: '쇼핑', color: 'amber' },
  SUBSCRIPTION: { type: 'expense', name: '구독', color: 'plum' },
  MEDICAL: { type: 'expense', name: '의료', color: 'sage' },
  SALARY: { type: 'income', name: '급여', color: 'teal' },
  SIDE_INCOME: { type: 'income', name: '부수입', color: 'sage' },
  INTEREST: { type: 'income', name: '이자', color: 'steel' },
  ALLOWANCE: { type: 'income', name: '용돈', color: 'amber' },
  REFUND: { type: 'income', name: '환급', color: 'indigo' },
} as const;

export type CategoryCode = keyof typeof DEFAULT_CATEGORY_CODES;

export interface CategoryItem {
  id: string;
  type: 'income' | 'expense';
  name: string;
  color: string;
  sortOrder: number;
  usageCount: { transactions: number; recurringRules: number; installments: number; total: number };
}

export interface CategoriesBody {
  income: CategoryItem[];
  expense: CategoryItem[];
  limits: { min: number; max: number };
  colorPresets: string[];
}

export interface CategoryTotalBody {
  type: string;
  categoryId: string;
  categoryName: string;
  categoryColor: string;
  total: number;
}

const idsByToken = new Map<string, Record<CategoryCode, string>>();

function isCode(value: unknown): value is CategoryCode {
  return typeof value === 'string' && value in DEFAULT_CATEGORY_CODES;
}

/** 토큰 사용자의 기본 카테고리 id를 읽어 기억합니다. 가입 직후에 부르세요. */
export async function registerCategories(
  server: App,
  token: string,
): Promise<Record<CategoryCode, string>> {
  const res = await request(server)
    .get('/api/categories')
    .set({ Authorization: `Bearer ${token}` })
    .expect(200);
  const body = res.body as CategoriesBody;
  const all = [...body.income, ...body.expense];
  const ids = {} as Record<CategoryCode, string>;
  for (const [code, def] of Object.entries(DEFAULT_CATEGORY_CODES)) {
    const found = all.find((item) => item.type === def.type && item.name === def.name);
    if (!found) throw new Error(`기본 카테고리 ${code}가 없습니다.`);
    ids[code as CategoryCode] = found.id;
  }
  idsByToken.set(token, ids);
  return ids;
}

/** 토큰 사용자의 기본 카테고리 id */
export function categoryIdOf(token: string, code: CategoryCode): string {
  const ids = idsByToken.get(token);
  if (!ids) throw new Error('registerCategories를 먼저 부르세요.');
  return ids[code];
}

/**
 * 요청 본문의 category(옛 코드)를 그 사용자의 categoryId로 바꿉니다.
 * 코드가 아닌 값(잘못된 값 테스트)은 categoryId에 그대로 넣습니다.
 */
export function withCategoryId<T extends object>(token: string, body: T): object {
  if (!('category' in body)) return body;
  const { category, ...rest } = body as T & { category: unknown };
  return { ...rest, categoryId: isCode(category) ? categoryIdOf(token, category) : category };
}

/** 응답의 category { id, name, color } → 옛 코드. 기본 카테고리가 아니거나 색이 다르면 그 이름 그대로 */
export function codeOfCategory(ref: { name: string; color: string }): string {
  const entry = Object.entries(DEFAULT_CATEGORY_CODES).find(
    ([, def]) => def.name === ref.name && def.color === ref.color,
  );
  return entry ? entry[0] : ref.name;
}

/** 거래·반복·할부 응답의 category 객체를 옛 코드로 바꿔 기존 기대값과 비교할 수 있게 합니다. */
export function legacyCategory<
  T extends { categoryId: string; category: { id: string; name: string; color: string } },
>(item: T): Omit<T, 'categoryId' | 'category'> & { category: string } {
  if (item.categoryId !== item.category.id) {
    throw new Error('categoryId와 category.id가 다릅니다.');
  }
  const { categoryId: _id, category, ...rest } = item;
  void _id;
  return { ...rest, category: codeOfCategory(category) };
}

/** 요약 byCategory → { type, category: 옛 코드, total } */
export function legacyByCategory(
  items: CategoryTotalBody[],
): { type: string; category: string; total: number }[] {
  return items.map((item) => ({
    type: item.type,
    category: codeOfCategory({ name: item.categoryName, color: item.categoryColor }),
    total: item.total,
  }));
}

/** 요약 응답(byCategory가 있는 객체)의 byCategory를 옛 코드 모양으로 바꿉니다. */
export function legacySummary<T extends { byCategory: CategoryTotalBody[] }>(
  body: T,
): Omit<T, 'byCategory'> & { byCategory: { type: string; category: string; total: number }[] } {
  return { ...body, byCategory: legacyByCategory(body.byCategory) };
}

type Json = Record<string, unknown>;

function isCategoryRef(value: unknown): value is { id: string; name: string; color: string } {
  return typeof value === 'object' && value !== null && 'name' in value && 'color' in value;
}

/** 응답 JSON 안의 카테고리 표현을 옛 코드 모양으로 바꿉니다(재귀). */
export function legacyJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(legacyJson);
  if (typeof value !== 'object' || value === null) return value;
  const obj = value as Json;
  const out: Json = {};
  for (const [key, inner] of Object.entries(obj)) {
    if (key === 'categoryId' && isCategoryRef(obj.category)) continue;
    if (key === 'category' && isCategoryRef(inner)) {
      if (obj.categoryId !== inner.id) throw new Error('categoryId와 category.id가 다릅니다.');
      out.category = codeOfCategory(inner);
    } else if (key === 'byCategory' && Array.isArray(inner)) {
      out.byCategory = legacyByCategory(inner as CategoryTotalBody[]);
    } else {
      out[key] = legacyJson(inner);
    }
  }
  return out;
}

/** supertest .expect(legacyResponse): 응답 본문의 카테고리를 옛 코드 모양으로 바꿉니다. */
export function legacyResponse(res: { body: unknown }): void {
  res.body = legacyJson(res.body);
}
