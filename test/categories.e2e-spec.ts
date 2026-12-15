import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import {
  CATEGORY_COLORS,
  CATEGORY_MESSAGES,
  CATEGORY_TYPE_MISMATCH_MESSAGE,
} from '../src/categories/categories.constants';
import { INSTALLMENT_MESSAGES } from '../src/installments/installments.constants';
import { PrismaService } from '../src/prisma/prisma.service';
import { CategoriesBody, CategoryItem, CategoryTotalBody } from './helpers/categories';

interface CategoryRefBody {
  id: string;
  name: string;
  color: string;
}

interface ErrorBody {
  statusCode: number;
  message: string | string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const DEFAULT_EXPENSE = [
  ['식비', 'coral'],
  ['교통', 'steel'],
  ['쇼핑', 'amber'],
  ['구독', 'plum'],
  ['의료', 'sage'],
];
const DEFAULT_INCOME = [
  ['급여', 'teal'],
  ['부수입', 'sage'],
  ['이자', 'steel'],
  ['용돈', 'amber'],
  ['환급', 'indigo'],
];
const NO_USAGE = { transactions: 0, recurringRules: 0, installments: 0, total: 0 };

/**
 * 사용자별 커스텀 카테고리 (/api/categories).
 * 실제 DB(DATABASE_URL)에 사용자를 만들고 카테고리·내역을 넣었다가 지웁니다.
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('사용자별 카테고리 (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const emails = [0, 1, 2, 3].map(() => `e2e-${randomUUID()}@example.com`);
  /** A: 주 사용자, B: 격리 확인용, C: 개수 제한·순서, D: 대체 삭제 */
  let tokenA: string;
  let tokenB: string;
  let tokenC: string;
  let tokenD: string;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function signup(email: string): Promise<string> {
    const res = await http()
      .post('/api/auth/signup')
      .send({ email, password: 'password123' })
      .expect(201);
    return (res.body as { accessToken: string }).accessToken;
  }

  async function categories(token: string): Promise<CategoriesBody> {
    const res = await http().get('/api/categories').set(auth(token)).expect(200);
    return res.body as CategoriesBody;
  }

  async function find(token: string, type: 'income' | 'expense', name: string) {
    const body = await categories(token);
    const found = body[type].find((item) => item.name === name);
    if (!found) throw new Error(`${type} ${name} 없음`);
    return found;
  }

  async function createCategory(token: string, body: object): Promise<CategoryItem> {
    const res = await http().post('/api/categories').set(auth(token)).send(body).expect(201);
    return res.body as CategoryItem;
  }

  async function expectError(req: request.Test, status: number, message: string): Promise<void> {
    const res = await req.expect(status);
    const body = res.body as ErrorBody;
    const messages = Array.isArray(body.message) ? body.message : [body.message];
    expect(messages).toContain(message);
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    [tokenA, tokenB, tokenC, tokenD] = await Promise.all(emails.map(signup));
  });

  afterAll(async () => {
    // 카테고리, 내역, 규칙, 할부는 onDelete: Cascade로 사용자와 함께 지워집니다.
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  describe('DB (마이그레이션과 제약)', () => {
    it('categories 테이블은 RLS가 켜져 있고 옛 enum은 없다', async () => {
      const [row] = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
        SELECT relrowsecurity FROM pg_class WHERE oid = 'public.categories'::regclass`;
      expect(row.relrowsecurity).toBe(true);
      const enums = await prisma.$queryRaw<{ typname: string }[]>`
        SELECT typname FROM pg_type WHERE typname = 'transaction_category'`;
      expect(enums).toEqual([]);
    });

    it.each([
      [{ name: '   ' }],
      [{ name: 'a'.repeat(13) }],
      [{ color: 'red' }],
      [{ sortOrder: -1 }],
    ])('DB도 %j를 막는다 (CHECK 제약)', async (overrides) => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: emails[0] } });
      await expect(
        prisma.category.create({
          data: {
            userId: user.id,
            type: 'expense',
            name: 'DB 검사',
            color: 'coral',
            sortOrder: 99,
            ...overrides,
          },
        }),
      ).rejects.toThrow();
    });

    it('쓰고 있는 카테고리는 DB에서도 지울 수 없다 (ON DELETE RESTRICT)', async () => {
      const food = await find(tokenA, 'expense', '식비');
      await http()
        .post('/api/transactions')
        .set(auth(tokenA))
        .send({ type: 'expense', date: '2020-01-01', categoryId: food.id, amount: 1 })
        .expect(201);
      await expect(prisma.category.delete({ where: { id: food.id } })).rejects.toThrow();
    });
  });

  describe('인증', () => {
    const id = randomUUID();
    it.each([
      ['get', '/api/categories'],
      ['post', '/api/categories'],
      ['patch', '/api/categories/reorder'],
      ['patch', `/api/categories/${id}`],
      ['delete', `/api/categories/${id}`],
    ] as const)('%s %s는 토큰이 없으면 401', async (method, path) => {
      await http()[method](path).expect(401);
    });
  });

  describe('가입 시 기본 카테고리', () => {
    it('지출 5개, 수입 5개를 정해진 이름·색·순서로 만든다', async () => {
      const body = await categories(tokenB);
      const shape = (items: CategoryItem[]) =>
        items.map(({ type, name, color, sortOrder, usageCount }) => ({
          type,
          name,
          color,
          sortOrder,
          usageCount,
        }));
      expect(shape(body.expense)).toEqual(
        DEFAULT_EXPENSE.map(([name, color], sortOrder) => ({
          type: 'expense',
          name,
          color,
          sortOrder,
          usageCount: NO_USAGE,
        })),
      );
      expect(shape(body.income)).toEqual(
        DEFAULT_INCOME.map(([name, color], sortOrder) => ({
          type: 'income',
          name,
          color,
          sortOrder,
          usageCount: NO_USAGE,
        })),
      );
      expect(body.limits).toEqual({ min: 1, max: 10 });
      expect(body.colorPresets).toEqual([...CATEGORY_COLORS]);
      expect([...body.income, ...body.expense].every((item) => UUID.test(item.id))).toBe(true);

      const user = await prisma.user.findUniqueOrThrow({ where: { email: emails[1] } });
      expect(await prisma.category.count({ where: { userId: user.id } })).toBe(10);
    });

    it('사용자마다 따로 만든다 (같은 이름이어도 id가 다르다)', async () => {
      const [a, b] = await Promise.all([categories(tokenA), categories(tokenB)]);
      const idsA = new Set([...a.income, ...a.expense].map((item) => item.id));
      expect([...b.income, ...b.expense].some((item) => idsA.has(item.id))).toBe(false);
    });
  });

  describe('POST /api/categories', () => {
    it('이름 앞뒤 공백을 지우고, 색을 빼면 그 유형에서 안 쓴 프리셋을 고르고, 맨 뒤에 붙인다', async () => {
      const created = await createCategory(tokenA, { type: 'expense', name: '  카페  ' });
      // 지출 기본 색: coral, steel, amber, plum, sage → 처음으로 안 쓴 프리셋은 rose
      expect(created).toEqual({
        id: expect.stringMatching(UUID) as unknown,
        type: 'expense',
        name: '카페',
        color: 'rose',
        sortOrder: 5,
        usageCount: NO_USAGE,
      });
      const next = await createCategory(tokenA, { type: 'expense', name: '술' });
      expect(next).toMatchObject({ color: 'ochre', sortOrder: 6 });
      const chosen = await createCategory(tokenA, {
        type: 'income',
        name: '배당',
        color: 'coral',
      });
      expect(chosen).toMatchObject({ type: 'income', color: 'coral', sortOrder: 5 });
    });

    it('같은 유형에 같은 이름(공백 제외)이 있으면 409, 다른 유형이면 된다', async () => {
      await expectError(
        http().post('/api/categories').set(auth(tokenA)).send({ type: 'expense', name: ' 카페' }),
        409,
        CATEGORY_MESSAGES.duplicateName,
      );
      await createCategory(tokenA, { type: 'income', name: '카페' });
      // 다른 사용자는 같은 이름을 써도 됩니다.
      await createCategory(tokenB, { type: 'expense', name: '카페' });
    });

    it.each([
      [{ type: 'expense', name: '' }, CATEGORY_MESSAGES.name],
      [{ type: 'expense', name: '   ' }, CATEGORY_MESSAGES.name],
      [{ type: 'expense', name: 'a'.repeat(13) }, CATEGORY_MESSAGES.name],
      [{ type: 'expense', name: 12 }, CATEGORY_MESSAGES.name],
      [{ type: 'expense' }, CATEGORY_MESSAGES.name],
      [{ type: 'transfer', name: '이체' }, CATEGORY_MESSAGES.type],
      [{ name: '유형없음' }, CATEGORY_MESSAGES.type],
      [{ type: 'expense', name: '색', color: 'red' }, CATEGORY_MESSAGES.color],
      [{ type: 'expense', name: '정렬', sortOrder: 0 }, 'property sortOrder should not exist'],
    ])('%j → 400', async (body, message) => {
      await expectError(http().post('/api/categories').set(auth(tokenC)).send(body), 400, message);
    });

    it('이름은 글자 수로 12자까지 받는다 (한글, 이모지 포함)', async () => {
      const name = '가나다라마바사아자차카😀';
      const created = await createCategory(tokenC, { type: 'income', name });
      expect(created.name).toBe(name);
      await http().delete(`/api/categories/${created.id}`).set(auth(tokenC)).expect(204);
    });

    it('한 유형에 10개까지 만들고 11번째는 400', async () => {
      for (let i = 1; i <= 5; i += 1) {
        await createCategory(tokenC, { type: 'expense', name: `추가${i}` });
      }
      const body = await categories(tokenC);
      expect(body.expense).toHaveLength(10);
      // 10색을 모두 쓰게 됩니다.
      expect(new Set(body.expense.map((item) => item.color)).size).toBe(10);
      expect(body.expense.map((item) => item.sortOrder)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

      await expectError(
        http().post('/api/categories').set(auth(tokenC)).send({ type: 'expense', name: '열하나' }),
        400,
        CATEGORY_MESSAGES.maxCount,
      );
      // 수입은 따로 셉니다.
      await createCategory(tokenC, { type: 'income', name: '수입6' });
    });

    it('동시에 여러 개를 만들어도 10개를 넘지 않는다', async () => {
      const results = await Promise.all(
        [1, 2, 3, 4, 5, 6].map((i) =>
          http()
            .post('/api/categories')
            .set(auth(tokenC))
            .send({ type: 'income', name: `동시${i}` }),
        ),
      );
      expect(results.map((res) => res.status).sort()).toEqual([201, 201, 201, 201, 400, 400]);
      expect((await categories(tokenC)).income).toHaveLength(10);
    });
  });

  describe('PATCH /api/categories/:id', () => {
    it('보낸 필드만 바꾼다', async () => {
      const cafe = await find(tokenA, 'expense', '카페');
      const res = await http()
        .patch(`/api/categories/${cafe.id}`)
        .set(auth(tokenA))
        .send({ name: ' 커피 ' })
        .expect(200);
      expect(res.body).toEqual({ ...cafe, name: '커피' });

      const colored = await http()
        .patch(`/api/categories/${cafe.id}`)
        .set(auth(tokenA))
        .send({ color: 'slate' })
        .expect(200);
      expect(colored.body).toEqual({ ...cafe, name: '커피', color: 'slate' });

      // 같은 이름으로 다시 저장해도 자기 자신과는 겹치지 않습니다.
      await http()
        .patch(`/api/categories/${cafe.id}`)
        .set(auth(tokenA))
        .send({ name: '커피' })
        .expect(200);
    });

    it('같은 유형의 다른 이름과 겹치면 409', async () => {
      const coffee = await find(tokenA, 'expense', '커피');
      await expectError(
        http().patch(`/api/categories/${coffee.id}`).set(auth(tokenA)).send({ name: '식비' }),
        409,
        CATEGORY_MESSAGES.duplicateName,
      );
    });

    it.each([
      [{ type: 'income' }, 'property type should not exist'],
      [{ name: '' }, CATEGORY_MESSAGES.name],
      [{ name: null }, CATEGORY_MESSAGES.name],
      [{ color: 'blue' }, CATEGORY_MESSAGES.color],
      [{ sortOrder: 3 }, 'property sortOrder should not exist'],
    ])('%j → 400', async (body, message) => {
      const coffee = await find(tokenA, 'expense', '커피');
      await expectError(
        http().patch(`/api/categories/${coffee.id}`).set(auth(tokenA)).send(body),
        400,
        message,
      );
    });

    it('id가 UUID가 아니면 400, 없거나 다른 사람의 카테고리면 404이고 바뀌지 않는다', async () => {
      await expectError(
        http().patch('/api/categories/not-a-uuid').set(auth(tokenA)).send({ name: 'x' }),
        400,
        CATEGORY_MESSAGES.id,
      );
      const coffee = await find(tokenA, 'expense', '커피');
      const missing = await http()
        .patch(`/api/categories/${randomUUID()}`)
        .set(auth(tokenA))
        .send({ name: '남의것' })
        .expect(404);
      const others = await http()
        .patch(`/api/categories/${coffee.id}`)
        .set(auth(tokenB))
        .send({ name: '남의것' })
        .expect(404);
      expect(others.body).toEqual(missing.body);
      expect((await find(tokenA, 'expense', '커피')).name).toBe('커피');
    });
  });

  describe('PATCH /api/categories/reorder', () => {
    it('보낸 순서대로 sortOrder를 0부터 매기고 전체 목록을 돌려준다', async () => {
      const before = await categories(tokenA);
      const reversed = [...before.income].reverse().map((item) => item.id);
      const res = await http()
        .patch('/api/categories/reorder')
        .set(auth(tokenA))
        .send({ type: 'income', orderedIds: reversed })
        .expect(200);
      const body = res.body as CategoriesBody;
      expect(body.income.map((item) => item.id)).toEqual(reversed);
      expect(body.income.map((item) => item.sortOrder)).toEqual(reversed.map((_, i) => i));
      // 다른 유형은 그대로입니다.
      expect(body.expense).toEqual(before.expense);
      expect(body.limits).toEqual({ min: 1, max: 10 });
      await expect(categories(tokenA)).resolves.toEqual(body);
    });

    it('id 집합이 그 유형의 내 카테고리와 정확히 같지 않으면 400이고 바뀌지 않는다', async () => {
      const before = await categories(tokenA);
      const ids = before.income.map((item) => item.id);
      const others = await categories(tokenB);
      const cases = [
        ids.slice(1), // 빠짐
        ids.slice(1).concat(ids[1]), // 겹침 (개수는 같음)
        [...ids.slice(1), others.income[0].id], // 다른 사람의 카테고리
        [...ids.slice(1), before.expense[0].id], // 다른 유형
        [...ids, randomUUID()], // 없는 id
        [], // 빈 배열
      ];
      for (const orderedIds of cases) {
        await expectError(
          http()
            .patch('/api/categories/reorder')
            .set(auth(tokenA))
            .send({ type: 'income', orderedIds }),
          400,
          CATEGORY_MESSAGES.orderedIdsMismatch,
        );
      }
      await expect(categories(tokenA)).resolves.toEqual(before);
    });

    it.each([
      [{ type: 'income', orderedIds: ['x'] }, CATEGORY_MESSAGES.orderedIds],
      [{ type: 'income', orderedIds: 'x' }, CATEGORY_MESSAGES.orderedIds],
      [{ type: 'income' }, CATEGORY_MESSAGES.orderedIds],
      [{ type: 'all', orderedIds: [] }, CATEGORY_MESSAGES.type],
    ])('%j → 400', async (body, message) => {
      await expectError(
        http().patch('/api/categories/reorder').set(auth(tokenA)).send(body),
        400,
        message,
      );
    });
  });

  describe('DELETE /api/categories/:id', () => {
    it('쓰지 않는 카테고리는 204로 지운다', async () => {
      const coffee = await find(tokenA, 'expense', '커피');
      await http().delete(`/api/categories/${coffee.id}`).set(auth(tokenA)).expect(204);
      const body = await categories(tokenA);
      expect(body.expense.map((item) => item.name)).not.toContain('커피');
      await http().delete(`/api/categories/${coffee.id}`).set(auth(tokenA)).expect(404);
    });

    it('다른 사람의 카테고리나 없는 id는 404이고 지워지지 않는다. UUID가 아니면 400', async () => {
      const salaryA = await find(tokenA, 'income', '급여');
      await http().delete(`/api/categories/${salaryA.id}`).set(auth(tokenB)).expect(404);
      await http().delete(`/api/categories/${randomUUID()}`).set(auth(tokenA)).expect(404);
      expect(await prisma.category.count({ where: { id: salaryA.id } })).toBe(1);
      await expectError(
        http().delete('/api/categories/abc').set(auth(tokenA)),
        400,
        CATEGORY_MESSAGES.id,
      );
      await expectError(
        http()
          .delete(`/api/categories/${salaryA.id}`)
          .query({ replacementCategoryId: 'abc' })
          .set(auth(tokenA)),
        400,
        CATEGORY_MESSAGES.replacementId,
      );
    });

    describe('쓰고 있는 카테고리를 대체 카테고리로 옮겨 지운다', () => {
      let shopping: CategoryItem;
      let food: CategoryItem;
      let salary: CategoryItem;
      let ruleId: string;
      let planId: string;
      const query = { month: '2026-12', today: '2026-12-01' };

      beforeAll(async () => {
        shopping = await find(tokenD, 'expense', '쇼핑');
        food = await find(tokenD, 'expense', '식비');
        salary = await find(tokenD, 'income', '급여');
        for (const [date, amount, categoryId] of [
          ['2026-12-03', 1000, shopping.id],
          ['2026-12-04', 2000, shopping.id],
          ['2026-12-05', 300, food.id],
        ] as const) {
          await http()
            .post('/api/transactions')
            .set(auth(tokenD))
            .send({ type: 'expense', date, categoryId, amount })
            .expect(201);
        }
        const rule = await http()
          .post('/api/recurring')
          .set(auth(tokenD))
          .send({
            type: 'expense',
            categoryId: shopping.id,
            amount: 50,
            dayOfMonth: 20,
            startMonth: '2026-11',
          })
          .expect(201);
        ruleId = (rule.body as { id: string }).id;
        // 11월 발생분을 수정해서 저장해 둡니다(거래 1건).
        await http()
          .put(`/api/recurring/${ruleId}/occurrences/2026-11`)
          .set(auth(tokenD))
          .send({ amount: 55 })
          .expect(200);
        const plan = await http()
          .post('/api/installments')
          .set(auth(tokenD))
          .send({
            categoryId: shopping.id,
            totalAmount: 900,
            totalMonths: 3,
            startDate: '2026-12-10',
          })
          .expect(201);
        planId = (plan.body as { id: string }).id;
      });

      it('usageCount가 거래(할부 회차, 저장된 반복 발생분 포함)·반복·할부 수를 센다', async () => {
        const current = await find(tokenD, 'expense', '쇼핑');
        // 거래: 일반 2 + 저장된 반복 발생분 1 + 할부 회차 3
        expect(current.usageCount).toEqual({
          transactions: 6,
          recurringRules: 1,
          installments: 1,
          total: 8,
        });
        expect((await find(tokenD, 'expense', '식비')).usageCount.total).toBe(1);
      });

      it('대체 카테고리 없이 지우면 400이고 아무것도 바뀌지 않는다', async () => {
        await expectError(
          http().delete(`/api/categories/${shopping.id}`).set(auth(tokenD)),
          400,
          CATEGORY_MESSAGES.replacementRequired,
        );
        expect((await find(tokenD, 'expense', '쇼핑')).usageCount.total).toBe(8);
      });

      it('대체 카테고리가 다른 유형, 자기 자신, 다른 사람의 것, 없는 id면 400', async () => {
        const otherUser = await find(tokenB, 'expense', '식비');
        for (const replacementCategoryId of [salary.id, shopping.id, otherUser.id, randomUUID()]) {
          await expectError(
            http()
              .delete(`/api/categories/${shopping.id}`)
              .query({ replacementCategoryId })
              .set(auth(tokenD)),
            400,
            CATEGORY_MESSAGES.replacementInvalid,
          );
        }
        expect((await find(tokenD, 'expense', '쇼핑')).usageCount.total).toBe(8);
      });

      it('대체 카테고리를 주면 거래·반복·할부를 모두 옮기고 지운다. 목록·요약·추이가 일치한다', async () => {
        const summaryBefore = await http()
          .get('/api/summary/monthly')
          .query(query)
          .set(auth(tokenD))
          .expect(200);
        const before = summaryBefore.body as {
          expenseTotal: number;
          byCategory: CategoryTotalBody[];
        };

        await http()
          .delete(`/api/categories/${shopping.id}`)
          .query({ replacementCategoryId: food.id })
          .set(auth(tokenD))
          .expect(204);

        expect(await prisma.category.count({ where: { id: shopping.id } })).toBe(0);
        const body = await categories(tokenD);
        expect(body.expense.map((item) => item.name)).toEqual(['식비', '교통', '구독', '의료']);
        expect(body.expense.find((item) => item.id === food.id)?.usageCount).toEqual({
          transactions: 7,
          recurringRules: 1,
          installments: 1,
          total: 9,
        });

        const foodRef: CategoryRefBody = { id: food.id, name: '식비', color: 'coral' };
        const transactions = await http()
          .get('/api/transactions')
          .query({ from: '2026-11-01', to: '2027-02-28', today: '2026-12-01' })
          .set(auth(tokenD))
          .expect(200);
        const rows = transactions.body as { categoryId: string; category: CategoryRefBody }[];
        // 실제 내역 3 + 저장된 11월 발생분 1 + 할부 회차 3 + 예정 반복(12월~2월) 3
        expect(rows).toHaveLength(10);
        expect(rows.every((row) => row.categoryId === food.id)).toBe(true);
        expect(rows.every((row) => JSON.stringify(row.category) === JSON.stringify(foodRef))).toBe(
          true,
        );

        const rules = await http().get('/api/recurring').set(auth(tokenD)).expect(200);
        expect((rules.body as { rules: { id: string }[] }).rules).toEqual([
          expect.objectContaining({ id: ruleId, categoryId: food.id, category: foodRef }),
        ]);

        const plans = await http()
          .get('/api/installments')
          .query({ today: '2026-12-01' })
          .set(auth(tokenD))
          .expect(200);
        expect((plans.body as { active: { id: string }[] }).active).toEqual([
          expect.objectContaining({ id: planId, categoryId: food.id, category: foodRef }),
        ]);

        // 12월: 일반 3,300 + 할부 300 + 예정 반복 50. 합계는 그대로이고 식비 한 줄로 합쳐집니다.
        const summaryAfter = await http()
          .get('/api/summary/monthly')
          .query(query)
          .set(auth(tokenD))
          .expect(200);
        const after = summaryAfter.body as {
          expenseTotal: number;
          byCategory: CategoryTotalBody[];
        };
        expect(after.expenseTotal).toBe(before.expenseTotal);
        expect(after.expenseTotal).toBe(3650);
        expect(before.byCategory).toHaveLength(2);
        expect(after.byCategory).toEqual([
          {
            type: 'expense',
            categoryId: food.id,
            categoryName: '식비',
            categoryColor: 'coral',
            total: 3650,
          },
        ]);

        const trend = await http()
          .get('/api/summary/trend')
          .query({ ...query, months: 2 })
          .set(auth(tokenD))
          .expect(200);
        const items = (
          trend.body as { items: { month: string; byCategory: CategoryTotalBody[] }[] }
        ).items;
        expect(items.map((item) => item.month)).toEqual(['2026-11', '2026-12']);
        expect(items[0].byCategory).toEqual([
          {
            type: 'expense',
            categoryId: food.id,
            categoryName: '식비',
            categoryColor: 'coral',
            total: 55,
          },
        ]);
        expect(items[1].byCategory).toEqual(after.byCategory);
      });

      it('대체 카테고리를 주어도 쓰는 항목이 없으면 그냥 지운다', async () => {
        const transport = await find(tokenD, 'expense', '교통');
        await http()
          .delete(`/api/categories/${transport.id}`)
          .query({ replacementCategoryId: food.id })
          .set(auth(tokenD))
          .expect(204);
        expect((await find(tokenD, 'expense', '식비')).usageCount.total).toBe(9);
      });
    });

    it('그 유형의 마지막 카테고리는 지울 수 없다 (400)', async () => {
      const body = await categories(tokenD);
      const [keep, ...rest] = body.income;
      for (const item of rest) {
        await http().delete(`/api/categories/${item.id}`).set(auth(tokenD)).expect(204);
      }
      await expectError(
        http().delete(`/api/categories/${keep.id}`).set(auth(tokenD)),
        400,
        CATEGORY_MESSAGES.lastOne,
      );
      // 마지막 하나는 대체 카테고리를 주어도(다른 유형이라) 지울 수 없습니다.
      await expectError(
        http()
          .delete(`/api/categories/${keep.id}`)
          .query({ replacementCategoryId: body.expense[0].id })
          .set(auth(tokenD)),
        400,
        CATEGORY_MESSAGES.lastOne,
      );
      const after = await categories(tokenD);
      expect(after.income.map((item) => item.id)).toEqual([keep.id]);
    });
  });

  describe('다른 사람의 카테고리는 쓸 수 없다', () => {
    let foreignExpense: string;
    let foreignIncome: string;

    beforeAll(async () => {
      foreignExpense = (await find(tokenB, 'expense', '식비')).id;
      foreignIncome = (await find(tokenB, 'income', '급여')).id;
    });

    it('GET은 자기 카테고리만 준다', async () => {
      const a = await categories(tokenA);
      const ids = [...a.income, ...a.expense].map((item) => item.id);
      expect(ids).not.toContain(foreignExpense);
    });

    it('거래·반복·할부를 만들 때 400', async () => {
      await expectError(
        http()
          .post('/api/transactions')
          .set(auth(tokenA))
          .send({ type: 'expense', date: '2026-12-01', categoryId: foreignExpense, amount: 1 }),
        400,
        CATEGORY_MESSAGES.categoryNotFound,
      );
      await expectError(
        http().post('/api/recurring').set(auth(tokenA)).send({
          type: 'income',
          categoryId: foreignIncome,
          amount: 1,
          dayOfMonth: 1,
          startMonth: '2026-01',
        }),
        400,
        CATEGORY_MESSAGES.categoryNotFound,
      );
      await expectError(
        http().post('/api/installments').set(auth(tokenA)).send({
          categoryId: foreignExpense,
          totalAmount: 100,
          totalMonths: 2,
          startDate: '2026-12-01',
        }),
        400,
        CATEGORY_MESSAGES.categoryNotFound,
      );
    });

    it('유형이 다른 내 카테고리도 400 (할부는 지출만)', async () => {
      const salary = await find(tokenA, 'income', '급여');
      await expectError(
        http().post('/api/installments').set(auth(tokenA)).send({
          categoryId: salary.id,
          totalAmount: 100,
          totalMonths: 2,
          startDate: '2026-12-01',
        }),
        400,
        INSTALLMENT_MESSAGES.category,
      );
      await expectError(
        http().post('/api/recurring').set(auth(tokenA)).send({
          type: 'expense',
          categoryId: salary.id,
          amount: 1,
          dayOfMonth: 1,
          startMonth: '2026-01',
        }),
        400,
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
    });

    it('반복 규칙 수정과 발생분 저장에도 400', async () => {
      const subscription = await find(tokenA, 'expense', '구독');
      const rule = await http()
        .post('/api/recurring')
        .set(auth(tokenA))
        .send({
          type: 'expense',
          categoryId: subscription.id,
          amount: 1,
          dayOfMonth: 1,
          startMonth: '2026-01',
        })
        .expect(201);
      const id = (rule.body as { id: string }).id;
      await expectError(
        http().patch(`/api/recurring/${id}`).set(auth(tokenA)).send({ categoryId: foreignExpense }),
        400,
        CATEGORY_MESSAGES.categoryNotFound,
      );
      await expectError(
        http()
          .put(`/api/recurring/${id}/occurrences/2026-03`)
          .set(auth(tokenA))
          .send({ categoryId: foreignExpense }),
        400,
        CATEGORY_MESSAGES.categoryNotFound,
      );
      await http().delete(`/api/recurring/${id}`).set(auth(tokenA)).expect(204);
    });
  });
});
