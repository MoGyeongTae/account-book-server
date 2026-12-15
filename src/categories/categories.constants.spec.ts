import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  CATEGORY_COLORS,
  CATEGORY_COUNT_MAX,
  DEFAULT_CATEGORIES,
  defaultCategoryRows,
  pickUnusedColor,
} from './categories.constants';
import { CreateCategoryDto } from './dto/create-category.dto';

describe('categories.constants', () => {
  it('색상 프리셋은 겹치지 않는 10개다', () => {
    expect(CATEGORY_COLORS).toEqual([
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
    ]);
    expect(new Set(CATEGORY_COLORS).size).toBe(CATEGORY_COUNT_MAX);
  });

  it('기본 카테고리는 마이그레이션 매핑과 같은 이름·색·순서다', () => {
    expect(defaultCategoryRows()).toEqual([
      { type: 'income', name: '급여', color: 'teal', sortOrder: 0 },
      { type: 'income', name: '부수입', color: 'sage', sortOrder: 1 },
      { type: 'income', name: '이자', color: 'steel', sortOrder: 2 },
      { type: 'income', name: '용돈', color: 'amber', sortOrder: 3 },
      { type: 'income', name: '환급', color: 'indigo', sortOrder: 4 },
      { type: 'expense', name: '식비', color: 'coral', sortOrder: 0 },
      { type: 'expense', name: '교통', color: 'steel', sortOrder: 1 },
      { type: 'expense', name: '쇼핑', color: 'amber', sortOrder: 2 },
      { type: 'expense', name: '구독', color: 'plum', sortOrder: 3 },
      { type: 'expense', name: '의료', color: 'sage', sortOrder: 4 },
    ]);
  });

  it('기본 카테고리 색은 모두 프리셋이다', () => {
    const colors = [...DEFAULT_CATEGORIES.income, ...DEFAULT_CATEGORIES.expense].map(
      (category) => category.color,
    );
    expect(colors.every((color) => (CATEGORY_COLORS as readonly string[]).includes(color))).toBe(
      true,
    );
  });

  it.each([
    [[], 'coral'],
    [['coral', 'steel', 'amber', 'plum', 'sage'], 'rose'],
    [['coral', 'amber'], 'steel'],
    [[...CATEGORY_COLORS], 'coral'],
  ])('pickUnusedColor(%j) = %s', (used, expected) => {
    expect(pickUnusedColor(used)).toBe(expected);
  });
});

describe('CreateCategoryDto', () => {
  const errors = (body: object) =>
    validateSync(plainToInstance(CreateCategoryDto, body)).map((error) => error.property);

  it.each([
    ['a', []],
    ['  카페  ', []],
    ['가나다라마바사아자차카타', []],
    // 이모지는 UTF-16으로 2칸이지만 한 글자로 셉니다(DB VARCHAR(12)와 같음).
    ['가나다라마바사아자차카😀', []],
    ['', ['name']],
    ['   ', ['name']],
    ['가나다라마바사아자차카타파', ['name']],
  ])('name %j', (name, expected) => {
    expect(errors({ type: 'expense', name })).toEqual(expected);
  });

  it('이름 앞뒤 공백을 지운다', () => {
    expect(plainToInstance(CreateCategoryDto, { type: 'expense', name: ' 카페 ' }).name).toBe(
      '카페',
    );
  });

  it('색은 프리셋만 받고 빼도 된다', () => {
    expect(errors({ type: 'income', name: 'a', color: 'teal' })).toEqual([]);
    expect(errors({ type: 'income', name: 'a', color: 'red' })).toEqual(['color']);
    expect(errors({ type: 'savings', name: 'a' })).toEqual(['type']);
  });
});
