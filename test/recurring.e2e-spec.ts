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
import { currentMonthInSeoul } from '../src/common/date-only';
import { PrismaService } from '../src/prisma/prisma.service';
import { RECURRING_MESSAGES } from '../src/recurring/recurring.constants';
import { MESSAGES } from '../src/transactions/transactions.constants';
import {
  categoryIdOf,
  legacyResponse,
  registerCategories,
  withCategoryId,
} from './helpers/categories';

interface RuleBody {
  id: string;
  type: 'income' | 'expense';
  category: string;
  amount: number;
  memo: string;
  dayOfMonth: number;
  startMonth: string;
  endMonth: string | null;
  isActive: boolean;
}

interface RuleListBody {
  rules: RuleBody[];
  monthlyIncomeTotal: number;
  monthlyExpenseTotal: number;
}

interface TransactionBody {
  id: string;
  type: 'income' | 'expense';
  date: string;
  category: string;
  amount: number;
  memo: string;
  isRecurring: boolean;
  recurringRuleId: string | null;
  recurringMonth: string | null;
  isUpcoming: boolean;
}

interface SummaryBody {
  month: string;
  incomeTotal: number;
  expenseTotal: number;
  balance: number;
  byCategory: { type: string; category: string; total: number }[];
  byDate: { date: string; income: number; expense: number }[];
  cycleStartDay: number;
  period: { from: string; to: string };
}

interface ErrorBody {
  statusCode: number;
  message: string | string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * 반복 수입/지출 규칙.
 * 실제 DB(DATABASE_URL)에 사용자 셋을 만들고 규칙과 내역을 넣었다가 지웁니다.
 * 날짜에 따라 결과가 바뀌지 않도록 today와 startMonth를 항상 직접 보냅니다.
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('반복 수입/지출 규칙 (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const emails = [0, 1, 2].map(() => `e2e-${randomUUID()}@example.com`);
  /** A: 주 사용자, B: 격리 확인용, C: 예산 시작일 25와 말일 당김 */
  let tokenA: string;
  let tokenB: string;
  let tokenC: string;
  let salary: RuleBody;
  let internet: RuleBody;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function signup(email: string): Promise<string> {
    const res = await http()
      .post('/api/auth/signup')
      .send({ email, password: 'password123' })
      .expect(201)
      .expect(legacyResponse);
    const token = (res.body as { accessToken: string }).accessToken;
    await registerCategories(app.getHttpServer(), token);
    return token;
  }

  async function createRule(token: string, input: object): Promise<RuleBody> {
    const res = await http()
      .post('/api/recurring')
      .set(auth(token))
      .send(withCategoryId(token, input))
      .expect(201)
      .expect(legacyResponse);
    return res.body as RuleBody;
  }

  async function listRules(token: string): Promise<RuleListBody> {
    const res = await http()
      .get('/api/recurring')
      .set(auth(token))
      .expect(200)
      .expect(legacyResponse);
    return res.body as RuleListBody;
  }

  async function list(token: string, query: Record<string, string>): Promise<TransactionBody[]> {
    const res = await http()
      .get('/api/transactions')
      .query(query)
      .set(auth(token))
      .expect(200)
      .expect(legacyResponse);
    return res.body as TransactionBody[];
  }

  async function summary(token: string, query: Record<string, string>): Promise<SummaryBody> {
    const res = await http()
      .get('/api/summary/monthly')
      .query(query)
      .set(auth(token))
      .expect(200)
      .expect(legacyResponse);
    return res.body as SummaryBody;
  }

  function putOccurrence(token: string, ruleId: string, month: string, body: object = {}) {
    return http()
      .put(`/api/recurring/${ruleId}/occurrences/${month}`)
      .set(auth(token))
      .send(withCategoryId(token, body))
      .expect(legacyResponse);
  }

  function skipOccurrence(token: string, ruleId: string, month: string) {
    return http().delete(`/api/recurring/${ruleId}/occurrences/${month}`).set(auth(token));
  }

  async function expect400(req: request.Test, message: string): Promise<void> {
    const res = await req.expect(400);
    const body = res.body as ErrorBody;
    const messages = Array.isArray(body.message) ? body.message : [body.message];
    expect(messages).toContain(message);
  }

  const ofRule = (rows: TransactionBody[], ruleId: string) =>
    rows.filter((row) => row.recurringRuleId === ruleId);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    [tokenA, tokenB, tokenC] = await Promise.all(emails.map(signup));
  });

  afterAll(async () => {
    // 규칙, 건너뛰기, 내역은 onDelete: Cascade로 사용자와 함께 지워집니다.
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  describe('마이그레이션', () => {
    it('recurring_rules 마이그레이션이 적용되어 있고 RLS가 켜져 있다', async () => {
      const migrations = await prisma.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM _prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      expect(migrations.map((row) => row.migration_name)).toEqual(
        expect.arrayContaining([expect.stringMatching(/_recurring_rules$/)]),
      );

      const tables = await prisma.$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`
        SELECT relname, relrowsecurity FROM pg_class
        WHERE relname IN ('recurring_rules', 'recurring_skips') AND relkind = 'r'`;
      expect(tables).toHaveLength(2);
      expect(tables.every((table) => table.relrowsecurity)).toBe(true);
    });

    it.each([
      { dayOfMonth: 0 },
      { dayOfMonth: 32 },
      { amount: 0 },
      { startMonth: '2026-13' },
      { startMonth: '2026-12', endMonth: '2026-11' },
    ])('DB도 %j를 막는다 (CHECK 제약)', async (overrides) => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: emails[0] } });
      await expect(
        prisma.recurringRule.create({
          data: {
            userId: user.id,
            type: 'expense',
            categoryId: categoryIdOf(tokenA, 'FOOD'),
            amount: 1,
            dayOfMonth: 1,
            startMonth: '2026-01',
            ...overrides,
          },
        }),
      ).rejects.toThrow();
    });
  });

  describe('인증', () => {
    const id = randomUUID();
    it.each([
      ['get', '/api/recurring'],
      ['post', '/api/recurring'],
      ['patch', `/api/recurring/${id}`],
      ['delete', `/api/recurring/${id}`],
      ['put', `/api/recurring/${id}/occurrences/2026-12`],
      ['delete', `/api/recurring/${id}/occurrences/2026-12`],
    ] as const)('%s %s는 토큰이 없으면 401', async (method, path) => {
      await http()[method](path).expect(401);
    });
  });

  describe('규칙 CRUD와 검증', () => {
    it('POST는 201과 규칙을 돌려준다', async () => {
      salary = await createRule(tokenA, {
        type: 'income',
        category: 'SALARY',
        amount: 1_200_000,
        memo: ' 월급 ',
        dayOfMonth: 10,
        startMonth: '2026-01',
      });
      expect(salary).toEqual({
        id: expect.stringMatching(UUID) as unknown,
        type: 'income',
        category: 'SALARY',
        amount: 1_200_000,
        memo: '월급',
        dayOfMonth: 10,
        startMonth: '2026-01',
        endMonth: null,
        isActive: true,
      });

      internet = await createRule(tokenA, {
        type: 'expense',
        category: 'SUBSCRIPTION',
        amount: 43000,
        memo: '인터넷',
        dayOfMonth: 21,
        startMonth: '2026-01',
        endMonth: null,
      });
      expect(internet.endMonth).toBeNull();
    });

    it('startMonth를 빼면 KST 이번 달이고 memo는 빈 문자열이다', async () => {
      const rule = await createRule(tokenA, {
        type: 'expense',
        category: 'FOOD',
        amount: 1,
        dayOfMonth: 1,
        endMonth: '2999-12',
      });
      expect(rule).toMatchObject({ startMonth: currentMonthInSeoul(), memo: '' });
      await http().delete(`/api/recurring/${rule.id}`).set(auth(tokenA)).expect(204);
    });

    const valid = {
      type: 'expense',
      category: 'FOOD',
      amount: 1000,
      dayOfMonth: 5,
      startMonth: '2026-01',
    };
    it.each([
      [{ category: 'SALARY' }, CATEGORY_TYPE_MISMATCH_MESSAGE],
      [{ type: 'income' }, CATEGORY_TYPE_MISMATCH_MESSAGE],
      [{ dayOfMonth: 0 }, RECURRING_MESSAGES.dayOfMonth],
      [{ dayOfMonth: 32 }, RECURRING_MESSAGES.dayOfMonth],
      [{ dayOfMonth: 1.5 }, RECURRING_MESSAGES.dayOfMonth],
      [{ dayOfMonth: undefined }, RECURRING_MESSAGES.dayOfMonth],
      [{ amount: 0 }, MESSAGES.amountMin],
      [{ amount: 1_000_000_001 }, MESSAGES.amountMax],
      [{ amount: '1000' }, MESSAGES.amountInt],
      [{ startMonth: '2026-13' }, RECURRING_MESSAGES.startMonth],
      [{ endMonth: '2026-1' }, RECURRING_MESSAGES.endMonth],
      [{ startMonth: '2026-12', endMonth: '2026-11' }, RECURRING_MESSAGES.monthOrder],
      [{ type: 'transfer' }, MESSAGES.type],
      [{ category: 'food' }, MESSAGES.categoryId],
      [{ category: randomUUID() }, CATEGORY_MESSAGES.categoryNotFound],
    ])('%j → 400', async (overrides, message) => {
      await expect400(
        http()
          .post('/api/recurring')
          .set(auth(tokenA))
          .send(withCategoryId(tokenA, { ...valid, ...overrides })),
        message,
      );
    });

    it('금액 경계값 1과 1,000,000,000, 반복일 1과 31은 된다', async () => {
      for (const overrides of [
        { amount: 1, dayOfMonth: 1 },
        { amount: 1_000_000_000, dayOfMonth: 31 },
      ]) {
        const rule = await createRule(tokenB, { ...valid, ...overrides });
        await http().delete(`/api/recurring/${rule.id}`).set(auth(tokenB)).expect(204);
      }
    });

    it('모르는 필드는 400', async () => {
      await http()
        .post('/api/recurring')
        .set(auth(tokenA))
        .send({ ...valid, userId: randomUUID() })
        .expect(400);
    });

    it('GET은 반복일 순서와 활성 규칙의 한 달 합계를 준다', async () => {
      await expect(listRules(tokenA)).resolves.toEqual({
        rules: [salary, internet],
        monthlyIncomeTotal: 1_200_000,
        monthlyExpenseTotal: 43000,
      });
    });

    it('PATCH는 보낸 필드만 바꾸고 기존 값과 합쳐 검사한다', async () => {
      await expect400(
        http().patch(`/api/recurring/${internet.id}`).set(auth(tokenA)).send({ type: 'income' }),
        CATEGORY_TYPE_MISMATCH_MESSAGE,
      );
      await expect400(
        http()
          .patch(`/api/recurring/${internet.id}`)
          .set(auth(tokenA))
          .send({ endMonth: '2025-12' }),
        RECURRING_MESSAGES.monthOrder,
      );
      await expect400(
        http().patch(`/api/recurring/${internet.id}`).set(auth(tokenA)).send({ dayOfMonth: 32 }),
        RECURRING_MESSAGES.dayOfMonth,
      );
      await expect400(
        http().patch(`/api/recurring/${internet.id}`).set(auth(tokenA)).send({ amount: null }),
        MESSAGES.amountInt,
      );

      const res = await http()
        .patch(`/api/recurring/${internet.id}`)
        .set(auth(tokenA))
        .send({ memo: '인터넷 요금', endMonth: '2030-12' })
        .expect(200)
        .expect(legacyResponse);
      expect(res.body).toEqual({ ...internet, memo: '인터넷 요금', endMonth: '2030-12' });

      const cleared = await http()
        .patch(`/api/recurring/${internet.id}`)
        .set(auth(tokenA))
        .send({ endMonth: null, memo: '인터넷' })
        .expect(200)
        .expect(legacyResponse);
      expect(cleared.body).toEqual(internet);
    });

    it('id가 UUID가 아니면 400, 없는 id면 404', async () => {
      await expect400(
        http().patch('/api/recurring/abc').set(auth(tokenA)).send({}),
        RECURRING_MESSAGES.id,
      );
      await http()
        .patch(`/api/recurring/${randomUUID()}`)
        .set(auth(tokenA))
        .send({ amount: 1 })
        .expect(404);
      await http().delete(`/api/recurring/${randomUUID()}`).set(auth(tokenA)).expect(404);
    });
  });

  describe('자동 반영 (예정 항목)', () => {
    let lunch: TransactionBody;

    beforeAll(async () => {
      const res = await http()
        .post('/api/transactions')
        .set(auth(tokenA))
        .send(
          withCategoryId(tokenA, {
            type: 'expense',
            date: '2026-12-12',
            category: 'FOOD',
            amount: 12000,
          }),
        )
        .expect(201)
        .expect(legacyResponse);
      lunch = res.body as TransactionBody;
    });

    it('목록에 날짜 내림차순으로 끼워 넣고, today 뒤의 예정 항목만 isUpcoming이다', async () => {
      const rows = await list(tokenA, { month: '2026-12', today: '2026-12-15' });
      expect(rows).toEqual([
        {
          id: `recurring:${internet.id}:2026-12`,
          type: 'expense',
          date: '2026-12-21',
          category: 'SUBSCRIPTION',
          amount: 43000,
          memo: '인터넷',
          isRecurring: true,
          recurringRuleId: internet.id,
          recurringMonth: '2026-12',
          isUpcoming: true,
          installmentPlanId: null,
          installmentIndex: null,
          installmentEndIndex: null,
          installmentTotalMonths: null,
          isPrepaid: false,
        },
        lunch,
        {
          id: `recurring:${salary.id}:2026-12`,
          type: 'income',
          date: '2026-12-10',
          category: 'SALARY',
          amount: 1_200_000,
          memo: '월급',
          isRecurring: true,
          recurringRuleId: salary.id,
          recurringMonth: '2026-12',
          isUpcoming: false,
          installmentPlanId: null,
          installmentIndex: null,
          installmentEndIndex: null,
          installmentTotalMonths: null,
          isPrepaid: false,
        },
      ]);
    });

    it('includeUpcoming=false면 isUpcoming 항목을 뺀다', async () => {
      const rows = await list(tokenA, {
        month: '2026-12',
        today: '2026-12-15',
        includeUpcoming: 'false',
      });
      expect(rows.map((row) => row.id)).toEqual([lunch.id, `recurring:${salary.id}:2026-12`]);
      const all = await list(tokenA, {
        month: '2026-12',
        today: '2026-12-15',
        includeUpcoming: 'true',
      });
      expect(all).toHaveLength(3);
    });

    it('요약에도 들어가고 includeUpcoming=false면 합계가 달라진다', async () => {
      const withUpcoming = await summary(tokenA, { month: '2026-12', today: '2026-12-15' });
      expect(withUpcoming).toEqual({
        month: '2026-12',
        incomeTotal: 1_200_000,
        expenseTotal: 55000,
        balance: 1_145_000,
        byCategory: [
          { type: 'income', category: 'SALARY', total: 1_200_000 },
          { type: 'expense', category: 'SUBSCRIPTION', total: 43000 },
          { type: 'expense', category: 'FOOD', total: 12000 },
        ],
        byDate: [
          { date: '2026-12-10', income: 1_200_000, expense: 0 },
          { date: '2026-12-12', income: 0, expense: 12000 },
          { date: '2026-12-21', income: 0, expense: 43000 },
        ],
        cycleStartDay: 1,
        period: { from: '2026-12-01', to: '2026-12-31' },
      });

      const withoutUpcoming = await summary(tokenA, {
        month: '2026-12',
        today: '2026-12-15',
        includeUpcoming: 'false',
      });
      expect(withoutUpcoming).toEqual({
        ...withUpcoming,
        expenseTotal: 12000,
        balance: 1_188_000,
        byCategory: [
          { type: 'income', category: 'SALARY', total: 1_200_000 },
          { type: 'expense', category: 'FOOD', total: 12000 },
        ],
        byDate: withUpcoming.byDate.slice(0, 2),
      });
    });

    it('목록 합계와 요약 합계가 includeUpcoming 값마다 같다', async () => {
      for (const includeUpcoming of ['true', 'false']) {
        const query = { month: '2026-12', today: '2026-12-15', includeUpcoming };
        const rows = await list(tokenA, query);
        const sum = (type: string) =>
          rows.filter((t) => t.type === type).reduce((total, t) => total + t.amount, 0);
        await expect(summary(tokenA, query)).resolves.toMatchObject({
          incomeTotal: sum('income'),
          expenseTotal: sum('expense'),
        });
      }
    });

    it('today가 지나면 isUpcoming이 false가 된다', async () => {
      const rows = await list(tokenA, { month: '2026-12', today: '2026-12-21' });
      expect(rows.every((row) => !row.isUpcoming)).toBe(true);
    });

    it('from/to 범위에서는 달마다 하나씩 나오고 startMonth 전에는 없다', async () => {
      const rows = await list(tokenA, {
        from: '2025-11-01',
        to: '2026-03-31',
        today: '2026-12-15',
      });
      expect(ofRule(rows, salary.id).map((row) => row.date)).toEqual([
        '2026-03-10',
        '2026-02-10',
        '2026-01-10',
      ]);
      expect(ofRule(rows, internet.id).map((row) => row.date)).toEqual([
        '2026-03-21',
        '2026-02-21',
        '2026-01-21',
      ]);
      await expect(list(tokenA, { month: '2025-12', today: '2026-12-15' })).resolves.toEqual([]);
    });

    it.each([
      [{ includeUpcoming: 'yes' }, MESSAGES.includeUpcoming],
      [{ includeUpcoming: '1' }, MESSAGES.includeUpcoming],
      [{ today: '2026-02-30' }, MESSAGES.today],
    ])('%j → 400 (목록, 요약 모두)', async (extra, message) => {
      await expect400(
        http()
          .get('/api/transactions')
          .query({ month: '2026-12', ...extra })
          .set(auth(tokenA)),
        message,
      );
      await expect400(
        http()
          .get('/api/summary/monthly')
          .query({ month: '2026-12', ...extra })
          .set(auth(tokenA)),
        message,
      );
    });

    it('예정 항목 id로 PATCH/DELETE /api/transactions/:id를 부르면 occurrences API를 안내하는 400', async () => {
      const id = `recurring:${salary.id}:2026-12`;
      await expect400(
        http().patch(`/api/transactions/${id}`).set(auth(tokenA)).send({ amount: 1 }),
        MESSAGES.virtualId,
      );
      await expect400(
        http().delete(`/api/transactions/${id}`).set(auth(tokenA)),
        MESSAGES.virtualId,
      );
    });
  });

  describe('한 달 발생분 수정과 건너뛰기', () => {
    let edited: TransactionBody;

    it('PUT은 그 달 발생분을 실제 내역으로 저장하고 예정 항목을 대신한다', async () => {
      const res = await putOccurrence(tokenA, salary.id, '2026-11', {
        amount: 1_500_000,
        memo: '보너스 포함',
      })
        .expect(200)
        .expect(legacyResponse);
      edited = res.body as TransactionBody;
      expect(edited).toEqual({
        id: expect.stringMatching(UUID) as unknown,
        type: 'income',
        date: '2026-11-10',
        category: 'SALARY',
        amount: 1_500_000,
        memo: '보너스 포함',
        isRecurring: true,
        recurringRuleId: salary.id,
        recurringMonth: '2026-11',
        isUpcoming: false,
        installmentPlanId: null,
        installmentIndex: null,
        installmentEndIndex: null,
        installmentTotalMonths: null,
        isPrepaid: false,
      });

      const rows = await list(tokenA, { month: '2026-11', today: '2026-11-01' });
      expect(ofRule(rows, salary.id)).toEqual([edited]);
    });

    it('다시 PUT하면 같은 내역을 고치고, 뺀 필드는 저장된 값을 유지한다', async () => {
      const res = await putOccurrence(tokenA, salary.id, '2026-11', { date: '2026-11-11' })
        .expect(200)
        .expect(legacyResponse);
      expect(res.body).toEqual({ ...edited, date: '2026-11-11' });
      edited = res.body as TransactionBody;
    });

    it('저장된 발생분은 PATCH /api/transactions/:id로도 고칠 수 있다', async () => {
      const res = await http()
        .patch(`/api/transactions/${edited.id}`)
        .set(auth(tokenA))
        .send({ memo: '직접 수정' })
        .expect(200)
        .expect(legacyResponse);
      expect(res.body).toEqual({ ...edited, memo: '직접 수정' });
    });

    it.each([
      ['2026-11', { date: '2026-12-01' }, RECURRING_MESSAGES.occurrenceDate],
      ['2026-11', { category: 'FOOD' }, CATEGORY_TYPE_MISMATCH_MESSAGE],
      ['2026-11', { amount: 0 }, MESSAGES.amountMin],
      ['2026-11', { type: 'expense' }, 'property type should not exist'],
      ['2025-12', {}, RECURRING_MESSAGES.monthOutOfRange],
      ['2026-13', {}, RECURRING_MESSAGES.month],
    ])('PUT %s %j → 400', async (month, body, message) => {
      await expect400(putOccurrence(tokenA, salary.id, month, body), message);
    });

    it('DELETE는 그 달을 건너뛰고 여러 번 불러도 204다', async () => {
      await skipOccurrence(tokenA, salary.id, '2026-10').expect(204);
      await skipOccurrence(tokenA, salary.id, '2026-10').expect(204);

      const rows = await list(tokenA, { month: '2026-10', today: '2026-10-01' });
      expect(ofRule(rows, salary.id)).toEqual([]);
      expect(ofRule(rows, internet.id)).toHaveLength(1);
      await expect(
        summary(tokenA, { month: '2026-10', today: '2026-10-01' }),
      ).resolves.toMatchObject({ incomeTotal: 0, expenseTotal: 43000 });
    });

    it('건너뛴 달을 PUT하면 건너뛰기가 지워지고 저장된다', async () => {
      const res = await putOccurrence(tokenA, salary.id, '2026-10')
        .expect(200)
        .expect(legacyResponse);
      expect(res.body).toMatchObject({ date: '2026-10-10', amount: 1_200_000, memo: '월급' });
      await expect(
        prisma.recurringSkip.count({ where: { ruleId: salary.id, month: '2026-10' } }),
      ).resolves.toBe(0);

      const rows = await list(tokenA, { month: '2026-10', today: '2026-10-01' });
      expect(ofRule(rows, salary.id)).toEqual([res.body]);
    });

    it('저장된 달을 DELETE로 건너뛰면 저장된 내역도 지운다', async () => {
      await skipOccurrence(tokenA, salary.id, '2026-10').expect(204);
      const rows = await list(tokenA, { month: '2026-10', today: '2026-10-01' });
      expect(ofRule(rows, salary.id)).toEqual([]);
    });

    it('저장된 발생분을 DELETE /api/transactions/:id로 지우면 예정 항목이 다시 나타나지 않는다', async () => {
      const res = await putOccurrence(tokenA, salary.id, '2026-08')
        .expect(200)
        .expect(legacyResponse);
      const { id } = res.body as TransactionBody;
      await http().delete(`/api/transactions/${id}`).set(auth(tokenA)).expect(204);

      const rows = await list(tokenA, { month: '2026-08', today: '2026-08-01' });
      expect(ofRule(rows, salary.id)).toEqual([]);
      // 다시 PUT하면 되살릴 수 있습니다.
      await putOccurrence(tokenA, salary.id, '2026-08').expect(200).expect(legacyResponse);
      expect(ofRule(await list(tokenA, { month: '2026-08' }), salary.id)).toHaveLength(1);
    });

    it('endMonth 뒤의 달은 400', async () => {
      const rule = await createRule(tokenA, {
        type: 'expense',
        category: 'MEDICAL',
        amount: 1,
        dayOfMonth: 1,
        startMonth: '2026-01',
        endMonth: '2026-02',
      });
      await expect400(
        skipOccurrence(tokenA, rule.id, '2026-03'),
        RECURRING_MESSAGES.monthOutOfRange,
      );
      await putOccurrence(tokenA, rule.id, '2026-02').expect(200).expect(legacyResponse);
      const rows = await list(tokenA, { from: '2026-01-01', to: '2026-06-30' });
      expect(ofRule(rows, rule.id).map((row) => row.recurringMonth)).toEqual([
        '2026-02',
        '2026-01',
      ]);
      await http().delete(`/api/recurring/${rule.id}`).set(auth(tokenA)).expect(204);
    });
  });

  describe('isActive와 규칙 삭제', () => {
    it('isActive false면 예정 항목이 사라지고 합계에서도 빠진다', async () => {
      await http()
        .patch(`/api/recurring/${internet.id}`)
        .set(auth(tokenA))
        .send({ isActive: false })
        .expect(200)
        .expect(legacyResponse);

      const rows = await list(tokenA, { month: '2026-12', today: '2026-12-15' });
      expect(ofRule(rows, internet.id)).toEqual([]);
      await expect(listRules(tokenA)).resolves.toMatchObject({ monthlyExpenseTotal: 0 });
      await expect(
        summary(tokenA, { month: '2026-12', today: '2026-12-15' }),
      ).resolves.toMatchObject({ expenseTotal: 12000 });

      await http()
        .patch(`/api/recurring/${internet.id}`)
        .set(auth(tokenA))
        .send({ isActive: true })
        .expect(200)
        .expect(legacyResponse);
      expect(ofRule(await list(tokenA, { month: '2026-12' }), internet.id)).toHaveLength(1);
    });

    it('규칙을 지우면 예정 항목은 사라지고 수정해서 저장한 내역은 일반 내역으로 남는다', async () => {
      const saved = (
        await putOccurrence(tokenA, salary.id, '2026-09', { amount: 999 })
          .expect(200)
          .expect(legacyResponse)
      ).body as TransactionBody;

      await http().delete(`/api/recurring/${salary.id}`).set(auth(tokenA)).expect(204);

      const sept = await list(tokenA, { month: '2026-09' });
      expect(sept.find((row) => row.id === saved.id)).toEqual({
        ...saved,
        isRecurring: false,
        recurringRuleId: null,
        recurringMonth: null,
      });
      const dec = await list(tokenA, { month: '2026-12' });
      expect(dec.some((row) => row.id.includes(salary.id))).toBe(false);
      await expect(listRules(tokenA)).resolves.toEqual({
        rules: [internet],
        monthlyIncomeTotal: 0,
        monthlyExpenseTotal: 43000,
      });
      await putOccurrence(tokenA, salary.id, '2026-12').expect(404);
      // 건너뛰기 기록은 규칙과 함께 지워집니다.
      await expect(prisma.recurringSkip.count({ where: { ruleId: salary.id } })).resolves.toBe(0);
    });
  });

  describe('다른 사용자 격리', () => {
    it('B에게는 A의 규칙과 예정 항목이 보이지 않는다', async () => {
      await expect(listRules(tokenB)).resolves.toEqual({
        rules: [],
        monthlyIncomeTotal: 0,
        monthlyExpenseTotal: 0,
      });
      await expect(list(tokenB, { month: '2026-12' })).resolves.toEqual([]);
      await expect(summary(tokenB, { month: '2026-12' })).resolves.toMatchObject({
        incomeTotal: 0,
        expenseTotal: 0,
      });
    });

    it('B가 A의 규칙을 고치거나 지우면 없는 규칙과 같은 404', async () => {
      const missing = await http()
        .patch(`/api/recurring/${randomUUID()}`)
        .set(auth(tokenB))
        .send({ amount: 1 })
        .expect(404);
      const others = await http()
        .patch(`/api/recurring/${internet.id}`)
        .set(auth(tokenB))
        .send({ amount: 1 })
        .expect(404);
      expect(others.body).toEqual(missing.body);

      await http().delete(`/api/recurring/${internet.id}`).set(auth(tokenB)).expect(404);
      await putOccurrence(tokenB, internet.id, '2026-12').expect(404);
      await skipOccurrence(tokenB, internet.id, '2026-12').expect(404);

      // A의 규칙은 그대로입니다.
      await expect(listRules(tokenA)).resolves.toMatchObject({ rules: [internet] });
      expect(ofRule(await list(tokenA, { month: '2026-12' }), internet.id)).toHaveLength(1);
    });
  });

  describe('예산 시작일 25와 말일 당김 (사용자 C)', () => {
    const rules: Record<number, RuleBody> = {};

    beforeAll(async () => {
      await http()
        .put('/api/budgets/settings')
        .set(auth(tokenC))
        .send({ cycleStartDay: 25 })
        .expect(200)
        .expect(legacyResponse);
      // 금액이 자릿수마다 달라서 합계만 보고도 어느 규칙이 들어갔는지 알 수 있습니다.
      for (const [dayOfMonth, amount] of [
        [24, 1],
        [25, 10],
        [26, 100],
      ]) {
        rules[dayOfMonth] = await createRule(tokenC, {
          type: 'expense',
          category: 'FOOD',
          amount,
          dayOfMonth,
          startMonth: '2026-01',
        });
      }
    });

    it('2026-12 예산 월(2026-11-25 ~ 2026-12-24)에 반복일 24/25/26이 한 번씩 들어간다', async () => {
      await expect(summary(tokenC, { month: '2026-12', today: '2026-11-01' })).resolves.toEqual({
        month: '2026-12',
        incomeTotal: 0,
        expenseTotal: 111,
        balance: -111,
        byCategory: [{ type: 'expense', category: 'FOOD', total: 111 }],
        byDate: [
          { date: '2026-11-25', income: 0, expense: 10 },
          { date: '2026-11-26', income: 0, expense: 100 },
          { date: '2026-12-24', income: 0, expense: 1 },
        ],
        cycleStartDay: 25,
        period: { from: '2026-11-25', to: '2026-12-24' },
      });
    });

    it('다음 예산 월에는 12-25, 12-26, 01-24가 들어가고 includeUpcoming=false는 today 이후를 뺀다', async () => {
      const jan = await summary(tokenC, { month: '2027-01', today: '2026-12-25' });
      expect(jan.byDate.map((entry) => entry.date)).toEqual([
        '2026-12-25',
        '2026-12-26',
        '2027-01-24',
      ]);
      expect(jan.expenseTotal).toBe(111);

      const janPast = await summary(tokenC, {
        month: '2027-01',
        today: '2026-12-25',
        includeUpcoming: 'false',
      });
      expect(janPast.expenseTotal).toBe(10);
      expect(janPast.byDate).toEqual([{ date: '2026-12-25', income: 0, expense: 10 }]);
    });

    it('기간 밖으로 옮겨 저장한 발생분은 그 기간에서 빠지고 예정 항목도 다시 생기지 않는다', async () => {
      // 2026-12의 반복일 24(12-24, 2026-12 예산 월)를 12-26(2027-01 예산 월)으로 옮깁니다.
      await putOccurrence(tokenC, rules[24].id, '2026-12', { date: '2026-12-26' })
        .expect(200)
        .expect(legacyResponse);
      await expect(
        summary(tokenC, { month: '2026-12', today: '2026-11-01' }),
      ).resolves.toMatchObject({ expenseTotal: 110 });
      await expect(
        summary(tokenC, { month: '2027-01', today: '2026-11-01' }),
      ).resolves.toMatchObject({ expenseTotal: 112 });
    });

    it.each([
      ['2026-02', '2026-02-28'],
      ['2028-02', '2028-02-29'],
      ['2026-04', '2026-04-30'],
      ['2026-05', '2026-05-31'],
    ])('반복일 31은 %s에 %s로 당긴다', async (month, date) => {
      const rule = await createRule(tokenC, {
        type: 'income',
        category: 'INTEREST',
        amount: 7,
        dayOfMonth: 31,
        startMonth: '2026-01',
      });
      const rows = await list(tokenC, { month, today: '2026-01-01' });
      expect(ofRule(rows, rule.id)).toEqual([
        expect.objectContaining({ date, recurringMonth: month, isUpcoming: true }),
      ]);
      await http().delete(`/api/recurring/${rule.id}`).set(auth(tokenC)).expect(204);
    });
  });
});
