import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import {
  CATEGORY_MESSAGES,
  CATEGORY_TYPE_MISMATCH_MESSAGE,
} from '../src/categories/categories.constants';
import { PrismaService } from '../src/prisma/prisma.service';
import { MESSAGES } from '../src/transactions/transactions.constants';
import {
  CategoriesBody,
  categoryIdOf,
  CategoryTotalBody,
  legacyCategory,
  legacySummary,
  registerCategories,
  withCategoryId,
} from './helpers/categories';

interface TransactionBody {
  id: string;
  type: 'income' | 'expense';
  date: string;
  category: string;
  amount: number;
  memo: string;
}

interface ErrorBody {
  statusCode: number;
  message: string | string[];
}

type TransactionInput = Omit<TransactionBody, 'id' | 'memo'> & { memo?: string };

/**
 * 실제 DB(DATABASE_URL)에 사용자 둘을 만들고 거래 내역을 넣었다가 지웁니다.
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('거래 내역, 월별 요약, 카테고리 (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const emails = [`e2e-${randomUUID()}@example.com`, `e2e-${randomUUID()}@example.com`];
  let tokenA: string;
  let tokenB: string;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function signup(email: string): Promise<string> {
    const res = await http()
      .post('/api/auth/signup')
      .send({ email, password: 'password123' })
      .expect(201);
    const token = (res.body as { accessToken: string }).accessToken;
    await registerCategories(app.getHttpServer(), token);
    return token;
  }

  /** 응답의 categoryId/category 객체를 옛 코드(category: 'FOOD')로 바꿉니다. */
  type RawTransaction = Omit<TransactionBody, 'category'> & {
    categoryId: string;
    category: { id: string; name: string; color: string };
  };
  const legacy = (body: unknown): TransactionBody => legacyCategory(body as RawTransaction);
  const summaryOf = (body: unknown) => legacySummary(body as { byCategory: CategoryTotalBody[] });

  async function create(token: string, input: TransactionInput): Promise<TransactionBody> {
    const res = await http()
      .post('/api/transactions')
      .set(auth(token))
      .send(withCategoryId(token, input))
      .expect(201);
    return legacy(res.body);
  }

  async function list(token: string, query: Record<string, string>): Promise<TransactionBody[]> {
    const res = await http().get('/api/transactions').query(query).set(auth(token)).expect(200);
    return (res.body as unknown[]).map(legacy);
  }

  async function expect400(req: request.Test, message: string): Promise<void> {
    const res = await req.expect(400);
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

    [tokenA, tokenB] = await Promise.all(emails.map(signup));
  });

  afterAll(async () => {
    // 거래 내역과 refresh 토큰은 onDelete: Cascade로 함께 지워집니다.
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  describe('마이그레이션 (prisma migrate deploy)', () => {
    it('transactions 마이그레이션이 적용되어 있다', async () => {
      const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM _prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      expect(rows.map((row) => row.migration_name)).toEqual(
        expect.arrayContaining([expect.stringMatching(/_transactions$/)]),
      );
    });

    it('transactions 테이블은 RLS가 켜져 있다', async () => {
      const [row] = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
        SELECT relrowsecurity FROM pg_class WHERE oid = 'public.transactions'::regclass`;
      expect(row.relrowsecurity).toBe(true);
    });

    it('DB도 금액 범위를 막는다 (CHECK 제약)', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: emails[0] } });
      await expect(
        prisma.transaction.create({
          data: {
            userId: user.id,
            type: 'expense',
            date: new Date('2026-01-01T00:00:00Z'),
            categoryId: categoryIdOf(tokenA, 'FOOD'),
            amount: 0,
          },
        }),
      ).rejects.toThrow();
    });
  });

  describe('인증', () => {
    it.each([
      ['get', '/api/transactions?month=2026-01'],
      ['post', '/api/transactions'],
      ['patch', `/api/transactions/${randomUUID()}`],
      ['delete', `/api/transactions/${randomUUID()}`],
      ['get', '/api/summary/monthly?month=2026-01'],
      ['get', '/api/categories'],
    ] as const)('%s %s는 토큰이 없으면 401', async (method, path) => {
      await http()[method](path).expect(401);
    });
  });

  describe('GET /api/categories', () => {
    it('가입한 사용자는 기본 카테고리를 가진다 (자세한 검사는 categories.e2e-spec.ts)', async () => {
      const res = await http().get('/api/categories').set(auth(tokenA)).expect(200);
      const body = res.body as CategoriesBody;
      expect(body.income[0].name).toBe('급여');
      expect(body.expense[0].name).toBe('식비');
    });
  });

  describe('POST /api/transactions', () => {
    it('201과 프론트 Transaction 모양을 돌려준다', async () => {
      const res = await http()
        .post('/api/transactions')
        .set(auth(tokenA))
        .send({
          type: 'expense',
          date: '2026-03-15',
          categoryId: categoryIdOf(tokenA, 'FOOD'),
          amount: 12000,
          memo: ' 점심 ',
        })
        .expect(201);

      expect(res.body).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
        type: 'expense',
        date: '2026-03-15',
        categoryId: categoryIdOf(tokenA, 'FOOD'),
        category: { id: categoryIdOf(tokenA, 'FOOD'), name: '식비', color: 'coral' },
        amount: 12000,
        memo: '점심',
        // 반복 규칙 기능으로 추가된 필드. 직접 만든 내역은 항상 아래 값입니다.
        isRecurring: false,
        recurringRuleId: null,
        recurringMonth: null,
        isUpcoming: false,
        // 할부 기능으로 추가된 필드. 직접 만든 내역은 항상 아래 값입니다.
        installmentPlanId: null,
        installmentIndex: null,
        installmentEndIndex: null,
        installmentTotalMonths: null,
        isPrepaid: false,
      });
    });

    it('memo를 빼면 빈 문자열로 저장한다', async () => {
      const created = await create(tokenA, {
        type: 'income',
        date: '2026-03-16',
        category: 'SALARY',
        amount: 1,
      });
      expect(created.memo).toBe('');
    });

    it('금액 상한(10억)까지 받는다', async () => {
      const created = await create(tokenA, {
        type: 'income',
        date: '2026-03-17',
        category: 'REFUND',
        amount: 1_000_000_000,
      });
      expect(created.amount).toBe(1_000_000_000);
    });

    it('type과 category가 맞지 않으면 400', async () => {
      await expect400(
        http()
          .post('/api/transactions')
          .set(auth(tokenA))
          .send(
            withCategoryId(tokenA, {
              type: 'income',
              date: '2026-03-15',
              category: 'FOOD',
              amount: 1000,
            }),
          ),
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
      await expect400(
        http()
          .post('/api/transactions')
          .set(auth(tokenA))
          .send(
            withCategoryId(tokenA, {
              type: 'expense',
              date: '2026-03-15',
              category: 'SALARY',
              amount: 1000,
            }),
          ),
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
    });

    it('다른 사람의 카테고리나 없는 카테고리면 400이고 저장하지 않는다', async () => {
      const before = await prisma.transaction.count({ where: { user: { email: emails[0] } } });
      for (const categoryId of [categoryIdOf(tokenB, 'FOOD'), randomUUID()]) {
        await expect400(
          http()
            .post('/api/transactions')
            .set(auth(tokenA))
            .send({ type: 'expense', date: '2026-03-15', categoryId, amount: 1000 }),
          CATEGORY_MESSAGES.categoryNotFound,
        );
      }
      expect(await prisma.transaction.count({ where: { user: { email: emails[0] } } })).toBe(
        before,
      );
    });

    const valid = { type: 'expense', date: '2026-03-15', category: 'FOOD', amount: 1000 };
    it.each([
      [{ ...valid, amount: 0 }, MESSAGES.amountMin],
      [{ ...valid, amount: -1 }, MESSAGES.amountMin],
      [{ ...valid, amount: 1_000_000_001 }, MESSAGES.amountMax],
      [{ ...valid, amount: 10.5 }, MESSAGES.amountInt],
      [{ ...valid, amount: '1000' }, MESSAGES.amountInt],
      [{ ...valid, date: '2026-02-30' }, MESSAGES.date],
      [{ ...valid, date: '2026-3-15' }, MESSAGES.date],
      [{ ...valid, date: '2026-03-15T00:00:00Z' }, MESSAGES.date],
      [{ ...valid, type: 'transfer' }, MESSAGES.type],
      [{ ...valid, category: 'food' }, MESSAGES.categoryId],
      [{ ...valid, category: undefined }, MESSAGES.categoryId],
      [{ ...valid, category: 'FOOD', extra: 1 }, 'property extra should not exist'],
      [{ ...valid, memo: 'a'.repeat(201) }, MESSAGES.memoMax],
      [{ ...valid, memo: 1 }, MESSAGES.memoString],
      [{ ...valid, userId: randomUUID() }, 'property userId should not exist'],
    ])('%j → 400 %s', async (body, message) => {
      await expect400(
        http().post('/api/transactions').set(auth(tokenA)).send(withCategoryId(tokenA, body)),
        message,
      );
    });

    it('memo는 200자까지 받는다', async () => {
      const created = await create(tokenA, { ...valid, type: 'expense', memo: '가'.repeat(200) });
      expect(created.memo).toHaveLength(200);
    });
  });

  describe('날짜와 월 경계', () => {
    // 이 블록은 2025년 데이터만 씁니다.
    it('월 경계 날짜가 밀리지 않고, month 조회가 그 달만 포함한다', async () => {
      const dates = ['2025-01-31', '2025-02-01', '2025-02-28', '2025-03-01', '2025-12-31'];
      for (const date of dates) {
        const created = await create(tokenA, {
          type: 'expense',
          date,
          category: 'TRANSPORT',
          amount: 100,
        });
        expect(created.date).toBe(date);
      }

      const feb = await list(tokenA, { month: '2025-02' });
      expect(feb.map((t) => t.date)).toEqual(['2025-02-28', '2025-02-01']);

      const jan = await list(tokenA, { month: '2025-01' });
      expect(jan.map((t) => t.date)).toEqual(['2025-01-31']);

      const dec = await list(tokenA, { month: '2025-12' });
      expect(dec.map((t) => t.date)).toEqual(['2025-12-31']);
    });

    it('DB에는 보낸 날짜 그대로 저장된다', async () => {
      const created = await create(tokenA, {
        type: 'expense',
        date: '2025-06-30',
        category: 'FOOD',
        amount: 100,
      });
      const [row] = await prisma.$queryRaw<{ date: string }[]>`
        SELECT to_char(date, 'YYYY-MM-DD') AS date FROM transactions WHERE id = ${created.id}::uuid`;
      expect(row.date).toBe('2025-06-30');
    });

    it('from/to는 양 끝 날짜를 포함한다', async () => {
      const rows = await list(tokenA, { from: '2025-02-01', to: '2025-03-01' });
      expect(rows.map((t) => t.date)).toEqual(['2025-03-01', '2025-02-28', '2025-02-01']);
    });
  });

  describe('GET /api/transactions', () => {
    it('날짜 내림차순, 같은 날짜는 최근에 만든 순서다', async () => {
      const first = await create(tokenA, {
        type: 'expense',
        date: '2024-05-10',
        category: 'FOOD',
        amount: 1,
      });
      const older = await create(tokenA, {
        type: 'expense',
        date: '2024-05-01',
        category: 'FOOD',
        amount: 2,
      });
      const second = await create(tokenA, {
        type: 'expense',
        date: '2024-05-10',
        category: 'FOOD',
        amount: 3,
      });

      const rows = await list(tokenA, { month: '2024-05' });
      expect(rows.map((t) => t.id)).toEqual([second.id, first.id, older.id]);
    });

    it.each([
      [{}, MESSAGES.rangeRequired],
      [{ from: '2024-05-01' }, MESSAGES.rangeRequired],
      [{ month: '2024-05', from: '2024-05-01', to: '2024-05-31' }, MESSAGES.rangeConflict],
      [{ from: '2024-05-02', to: '2024-05-01' }, MESSAGES.rangeOrder],
      [{ from: '2024-01-01', to: '2025-01-01' }, MESSAGES.rangeTooLong],
      [{ from: '2024-02-30', to: '2024-03-01' }, MESSAGES.date],
      [{ month: '2024-13' }, MESSAGES.month],
      [{ month: '2024-5' }, MESSAGES.month],
    ])('%j → 400 %s', async (query, message) => {
      await expect400(http().get('/api/transactions').query(query).set(auth(tokenA)), message);
    });

    it('1년(다음 해 같은 날짜 전날)까지는 조회된다', async () => {
      await list(tokenA, { from: '2024-01-01', to: '2024-12-31' });
    });
  });

  describe('PATCH /api/transactions/:id', () => {
    let target: TransactionBody;

    beforeAll(async () => {
      target = await create(tokenA, {
        type: 'expense',
        date: '2024-07-10',
        category: 'SHOPPING',
        amount: 5000,
        memo: '원래',
      });
    });

    it('보낸 필드만 바꾸고 200', async () => {
      const res = await http()
        .patch(`/api/transactions/${target.id}`)
        .set(auth(tokenA))
        .send({ amount: 7000, date: '2024-07-31' })
        .expect(200);

      expect(legacy(res.body)).toEqual({ ...target, amount: 7000, date: '2024-07-31' });
    });

    it('type만 바꿔서 기존 카테고리와 맞지 않으면 400', async () => {
      await expect400(
        http().patch(`/api/transactions/${target.id}`).set(auth(tokenA)).send({ type: 'income' }),
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
    });

    it('categoryId만 바꿔서 기존 type과 맞지 않으면 400', async () => {
      await expect400(
        http()
          .patch(`/api/transactions/${target.id}`)
          .set(auth(tokenA))
          .send({ categoryId: categoryIdOf(tokenA, 'INTEREST') }),
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
    });

    it('다른 사람의 카테고리로는 바꿀 수 없다 (400)', async () => {
      await expect400(
        http()
          .patch(`/api/transactions/${target.id}`)
          .set(auth(tokenA))
          .send({ categoryId: categoryIdOf(tokenB, 'SHOPPING') }),
        CATEGORY_MESSAGES.categoryNotFound,
      );
    });

    it('type과 categoryId를 함께 바꾸면 된다', async () => {
      const res = await http()
        .patch(`/api/transactions/${target.id}`)
        .set(auth(tokenA))
        .send({ type: 'income', categoryId: categoryIdOf(tokenA, 'INTEREST'), memo: '' })
        .expect(200);

      expect(legacy(res.body)).toMatchObject({ type: 'income', category: 'INTEREST', memo: '' });
    });

    it.each([
      [{ amount: null }, MESSAGES.amountInt],
      [{ categoryId: null }, MESSAGES.categoryId],
      [{ categoryId: 'INTEREST' }, MESSAGES.categoryId],
      [{ category: 'INTEREST' }, 'property category should not exist'],
      [{ memo: null }, MESSAGES.memoString],
      [{ date: '2024-02-30' }, MESSAGES.date],
      [{ id: randomUUID() }, 'property id should not exist'],
    ])('%j → 400 %s', async (body, message) => {
      await expect400(
        http().patch(`/api/transactions/${target.id}`).set(auth(tokenA)).send(body),
        message,
      );
    });

    it('id가 UUID가 아니면 400', async () => {
      await expect400(
        http().patch('/api/transactions/not-a-uuid').set(auth(tokenA)).send({ amount: 1 }),
        MESSAGES.id,
      );
    });

    it('없는 id와 남의 내역은 똑같이 404이고 바뀌지 않는다', async () => {
      const missing = await http()
        .patch(`/api/transactions/${randomUUID()}`)
        .set(auth(tokenA))
        .send({ amount: 1 })
        .expect(404);
      const others = await http()
        .patch(`/api/transactions/${target.id}`)
        .set(auth(tokenB))
        .send({ amount: 1 })
        .expect(404);

      expect(others.body).toEqual(missing.body);
      const row = await prisma.transaction.findUniqueOrThrow({ where: { id: target.id } });
      expect(row.amount).toBe(7000);
    });
  });

  describe('DELETE /api/transactions/:id', () => {
    it('남의 내역은 404이고 지워지지 않는다. 본인은 204로 지우고, 다시 지우면 404', async () => {
      const target = await create(tokenA, {
        type: 'expense',
        date: '2024-08-01',
        category: 'MEDICAL',
        amount: 1,
      });

      await http().delete(`/api/transactions/${target.id}`).set(auth(tokenB)).expect(404);
      expect(await prisma.transaction.count({ where: { id: target.id } })).toBe(1);

      const res = await http()
        .delete(`/api/transactions/${target.id}`)
        .set(auth(tokenA))
        .expect(204);
      expect(res.text).toBe('');
      expect(await prisma.transaction.count({ where: { id: target.id } })).toBe(0);

      await http().delete(`/api/transactions/${target.id}`).set(auth(tokenA)).expect(404);
    });

    it('id가 UUID가 아니면 400', async () => {
      await expect400(http().delete('/api/transactions/123').set(auth(tokenA)), MESSAGES.id);
    });
  });

  describe('사용자 격리', () => {
    it('다른 사용자의 내역은 목록과 요약에 보이지 않는다', async () => {
      await create(tokenB, { type: 'income', date: '2024-05-10', category: 'SALARY', amount: 999 });

      const rowsA = await list(tokenA, { month: '2024-05' });
      const rowsB = await list(tokenB, { month: '2024-05' });
      expect(rowsA).toHaveLength(3);
      expect(rowsB).toHaveLength(1);
      expect(rowsB[0]).toMatchObject({ category: 'SALARY', amount: 999 });
      expect(rowsA.map((t) => t.id)).not.toContain(rowsB[0].id);

      const summaryB = await http()
        .get('/api/summary/monthly')
        .query({ month: '2024-05' })
        .set(auth(tokenB))
        .expect(200);
      expect(summaryB.body).toMatchObject({ incomeTotal: 999, expenseTotal: 0 });
    });
  });

  describe('GET /api/summary/monthly', () => {
    // 이 블록은 2023년 데이터만 씁니다.
    beforeAll(async () => {
      const inputs: TransactionInput[] = [
        // 경계 밖: 집계에 들어가면 안 됩니다.
        { type: 'expense', date: '2023-09-30', category: 'FOOD', amount: 777 },
        { type: 'income', date: '2023-11-01', category: 'SALARY', amount: 777 },
        // 10월
        { type: 'income', date: '2023-10-01', category: 'SALARY', amount: 1_000_000_000 },
        { type: 'income', date: '2023-10-25', category: 'SALARY', amount: 1_000_000_000 },
        { type: 'income', date: '2023-10-25', category: 'SIDE_INCOME', amount: 1_000_000_000 },
        { type: 'income', date: '2023-10-31', category: 'INTEREST', amount: 1234 },
        { type: 'expense', date: '2023-10-01', category: 'FOOD', amount: 12000 },
        { type: 'expense', date: '2023-10-01', category: 'FOOD', amount: 8000 },
        { type: 'expense', date: '2023-10-15', category: 'SUBSCRIPTION', amount: 50000 },
        { type: 'expense', date: '2023-10-31', category: 'TRANSPORT', amount: 1500 },
      ];
      for (const input of inputs) {
        await create(tokenA, input);
      }
    });

    it('DB 집계 결과가 정확하고 월 밖의 내역은 빠진다 (합계가 int4 범위를 넘어도 된다)', async () => {
      const res = await http()
        .get('/api/summary/monthly')
        .query({ month: '2023-10' })
        .set(auth(tokenA))
        .expect(200);

      expect(summaryOf(res.body)).toEqual({
        month: '2023-10',
        incomeTotal: 3_000_001_234,
        expenseTotal: 71500,
        balance: 3_000_001_234 - 71500,
        byCategory: [
          { type: 'income', category: 'SALARY', total: 2_000_000_000 },
          { type: 'income', category: 'SIDE_INCOME', total: 1_000_000_000 },
          { type: 'income', category: 'INTEREST', total: 1234 },
          { type: 'expense', category: 'SUBSCRIPTION', total: 50000 },
          { type: 'expense', category: 'FOOD', total: 20000 },
          { type: 'expense', category: 'TRANSPORT', total: 1500 },
        ],
        byDate: [
          { date: '2023-10-01', income: 1_000_000_000, expense: 20000 },
          { date: '2023-10-15', income: 0, expense: 50000 },
          { date: '2023-10-25', income: 2_000_000_000, expense: 0 },
          { date: '2023-10-31', income: 1234, expense: 1500 },
        ],
        // 예산 시작일 기본값 1: 기존 필드는 그대로이고 기간은 그 달 1일 ~ 말일입니다.
        cycleStartDay: 1,
        period: { from: '2023-10-01', to: '2023-10-31' },
      });
    });

    it('목록 합계와 요약 합계가 같다', async () => {
      const rows = await list(tokenA, { month: '2023-10' });
      const sum = (type: string) =>
        rows.filter((t) => t.type === type).reduce((total, t) => total + t.amount, 0);

      const res = await http()
        .get('/api/summary/monthly')
        .query({ month: '2023-10' })
        .set(auth(tokenA))
        .expect(200);
      expect(res.body).toMatchObject({ incomeTotal: sum('income'), expenseTotal: sum('expense') });
    });

    it('내역이 없는 달은 0과 빈 배열', async () => {
      const res = await http()
        .get('/api/summary/monthly')
        .query({ month: '2000-01' })
        .set(auth(tokenA))
        .expect(200);
      expect(res.body).toEqual({
        month: '2000-01',
        incomeTotal: 0,
        expenseTotal: 0,
        balance: 0,
        byCategory: [],
        byDate: [],
        cycleStartDay: 1,
        period: { from: '2000-01-01', to: '2000-01-31' },
      });
    });

    it.each([{}, { month: '2023-1' }, { month: '2023-10-01' }, { month: '2023-00' }])(
      '%j → 400',
      async (query) => {
        await expect400(
          http().get('/api/summary/monthly').query(query).set(auth(tokenA)),
          MESSAGES.month,
        );
      },
    );
  });

  describe('사용자 삭제', () => {
    it('사용자를 지우면 거래 내역도 함께 지워진다 (onDelete: Cascade)', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: emails[1] } });
      expect(await prisma.transaction.count({ where: { userId: user.id } })).toBeGreaterThan(0);

      await prisma.user.delete({ where: { id: user.id } });

      expect(await prisma.transaction.count({ where: { userId: user.id } })).toBe(0);
    });
  });
});
