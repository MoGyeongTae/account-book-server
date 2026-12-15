import { TransactionType } from '@prisma/client';

/**
 * 카테고리 색상 프리셋 키. 프론트가 키마다 실제 색을 정합니다.
 * DB CHECK 제약(categories_color_preset)과 같아야 합니다. 순서는 색을 자동으로 고를 때의 우선순위입니다.
 */
export const CATEGORY_COLORS = [
  'coral',
  'amber',
  'steel',
  'sage',
  'plum',
  'rose',
  'ochre',
  'indigo',
  'teal',
  'slate',
] as const;

export type CategoryColor = (typeof CATEGORY_COLORS)[number];

/** 유형(수입/지출)마다 가질 수 있는 카테고리 수 */
export const CATEGORY_COUNT_MIN = 1;
export const CATEGORY_COUNT_MAX = 10;

/** 이름 길이(앞뒤 공백을 지운 뒤). DB 컬럼 VARCHAR(12), CHECK 제약(categories_name_length)과 같아야 합니다. */
export const CATEGORY_NAME_MIN_LENGTH = 1;
export const CATEGORY_NAME_MAX_LENGTH = 12;

export const TRANSACTION_TYPES = Object.values(TransactionType);

export interface DefaultCategory {
  name: string;
  color: CategoryColor;
}

/**
 * 가입할 때 만드는 기본 카테고리. 배열 순서가 sortOrder(0부터)입니다.
 * 옛 enum을 옮긴 마이그레이션(20261216090000_custom_categories)의 매핑과 이름·색·순서가 같습니다.
 */
export const DEFAULT_CATEGORIES: Readonly<Record<TransactionType, readonly DefaultCategory[]>> = {
  [TransactionType.expense]: [
    { name: '식비', color: 'coral' },
    { name: '교통', color: 'steel' },
    { name: '쇼핑', color: 'amber' },
    { name: '구독', color: 'plum' },
    { name: '의료', color: 'sage' },
  ],
  [TransactionType.income]: [
    { name: '급여', color: 'teal' },
    { name: '부수입', color: 'sage' },
    { name: '이자', color: 'steel' },
    { name: '용돈', color: 'amber' },
    { name: '환급', color: 'indigo' },
  ],
};

/** 기본 카테고리 10개를 만들 행. 가입 트랜잭션 안에서 씁니다. */
export function defaultCategoryRows(): {
  type: TransactionType;
  name: string;
  color: CategoryColor;
  sortOrder: number;
}[] {
  return TRANSACTION_TYPES.flatMap((type) =>
    DEFAULT_CATEGORIES[type].map((category, sortOrder) => ({ type, ...category, sortOrder })),
  );
}

/** 그 유형에서 아직 쓰지 않은 첫 프리셋. 모두 쓰고 있으면 첫 프리셋입니다. */
export function pickUnusedColor(used: Iterable<string>): CategoryColor {
  const usedSet = new Set(used);
  return CATEGORY_COLORS.find((color) => !usedSet.has(color)) ?? CATEGORY_COLORS[0];
}

export const CATEGORY_MESSAGES = {
  id: 'id는 UUID 형식이어야 합니다.',
  type: "카테고리 유형은 'income' 또는 'expense'여야 합니다.",
  name: `카테고리 이름은 앞뒤 공백을 빼고 ${CATEGORY_NAME_MIN_LENGTH} ~ ${CATEGORY_NAME_MAX_LENGTH}자여야 합니다.`,
  color: `색상은 ${CATEGORY_COLORS.join(', ')} 중 하나여야 합니다.`,
  notFound: '카테고리를 찾을 수 없습니다.',
  duplicateName: '같은 유형에 같은 이름의 카테고리가 이미 있습니다.',
  maxCount: `카테고리는 유형마다 최대 ${CATEGORY_COUNT_MAX}개까지 만들 수 있습니다.`,
  lastOne: `카테고리는 유형마다 최소 ${CATEGORY_COUNT_MIN}개가 있어야 합니다. 마지막 카테고리는 지울 수 없습니다.`,
  replacementRequired:
    '이 카테고리를 쓰는 거래·반복·할부가 있습니다. replacementCategoryId로 옮길 카테고리를 지정해 주세요.',
  replacementInvalid:
    '대체 카테고리는 지우려는 카테고리와 다른, 같은 유형의 내 카테고리여야 합니다.',
  replacementId: 'replacementCategoryId는 UUID 형식이어야 합니다.',
  orderedIds: 'orderedIds는 UUID 배열이어야 합니다.',
  orderedIdsMismatch: 'orderedIds는 그 유형의 내 카테고리 id를 빠짐없이 한 번씩 담아야 합니다.',
  inUseConflict: '삭제하는 동안 이 카테고리를 쓰는 항목이 생겼습니다. 다시 시도해 주세요.',
  /** 거래·반복·할부 요청의 categoryId */
  categoryId: 'categoryId는 UUID 형식이어야 합니다.',
  categoryNotFound: '카테고리를 찾을 수 없습니다. GET /api/categories의 id를 쓰세요.',
} as const;

export const CATEGORY_TYPE_MISMATCH_MESSAGE = '거래 유형에 맞지 않는 카테고리입니다.';
