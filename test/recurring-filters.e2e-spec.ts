import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { legacyResponse, registerCategories, withCategoryId } from './helpers/categories';
import { MESSAGES } from '../src/transactions/transactions.constants';

interface RuleBody {
  id: string;
}

interface TransactionBody {
  id: string;
  type: 'income' | 'expense';
  date: string;
  category: string;
  amount: number;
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

/**
 * 고정 지출/고정 수입 포함 필터(includeRecurringExpense, includeRecurringIncome).
 * 실제 DB(DATABASE_URL)에 사용자 둘을 만들고 규칙과 내역을 넣었다가 지웁니다.
 * 날짜에 따라 결과가 바뀌지 않도록 today를 항상 직접 보냅니다(2026-12-12).
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('고정 지출/고정 수입 포함 필터 (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const emails = [0, 1].map(() => `e2e-${randomUUID()}@example.com`);
  /** A: 예산 시작일 1, B: 예산 시작일 25 */
  let tokenA: string;
  let tokenB: string;

  const TODAY = '2026-12-12';
  const MONTH = { month: '2026-12', today: TODAY };

  /** 이름 → 목록에 나오는 id */
  const ids: Record<string, string> = {};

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
      .send(withCategoryId(token, { startMonth: '2026-01', ...input }))
      .expect(201)
      .expect(legacyResponse);
    return res.body as RuleBody;
  }

  async function createTransaction(token: string, input: object): Promise<TransactionBody> {
    const res = await http()
      .post('/api/transactions')
      .set(auth(token))
      .send(withCategoryId(token, input))
      .expect(201)
      .expect(legacyResponse);
    return res.body as TransactionBody;
  }

  async function putOccurrence(token: string, ruleId: string, month: string, body: object) {
    const res = await http()
      .put(`/api/recurring/${ruleId}/occurrences/${month}`)
      .set(auth(token))
      .send(withCategoryId(token, body))
      .expect(200)
      .expect(legacyResponse);
    return res.body as TransactionBody;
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

  /** 목록을 이름으로 바꿔 순서와 관계없이 비교합니다. */
  async function listNames(query: Record<string, string>): Promise<string[]> {
    const byId = new Map(Object.entries(ids).map(([name, id]) => [id, name]));
    const rows = await list(tokenA, query);
    return rows.map((row) => byId.get(row.id) ?? row.id).sort();
  }

  const names = (...values: string[]) => [...values].sort();

  const INCOME_RECURRING = ['salary', 'allowance', 'interest'];
  const INCOME_NORMAL = ['sideIncome'];
  const EXPENSE_RECURRING = ['shopping', 'phone', 'internet', 'insurance', 'gym'];
  const EXPENSE_NORMAL = ['food', 'orphan'];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    [tokenA, tokenB] = await Promise.all(emails.map(signup));

    // 사용자 A, 2026-12 (today 2026-12-12). 금액은 자릿수가 달라 합계로 어느 항목이 들어갔는지 알 수 있습니다.
    // 반복 수입: 지난 날(10일), 오늘(12일), 예정(25일)
    const salary = await createRule(tokenA, {
      type: 'income',
      category: 'SALARY',
      amount: 3_000_000,
      dayOfMonth: 10,
    });
    const allowance = await createRule(tokenA, {
      type: 'income',
      category: 'ALLOWANCE',
      amount: 200_000,
      dayOfMonth: 12,
    });
    const interest = await createRule(tokenA, {
      type: 'income',
      category: 'INTEREST',
      amount: 40_000,
      dayOfMonth: 25,
    });
    // 반복 지출: 지난 날(5일), 오늘(12일), 예정(21일), 수정해서 저장한 지난 발생분(8일), 수정해서 저장한 미래 발생분(28일)
    const shopping = await createRule(tokenA, {
      type: 'expense',
      category: 'SHOPPING',
      amount: 500_000,
      dayOfMonth: 5,
    });
    const phone = await createRule(tokenA, {
      type: 'expense',
      category: 'SUBSCRIPTION',
      amount: 60_000,
      dayOfMonth: 12,
    });
    const internet = await createRule(tokenA, {
      type: 'expense',
      category: 'SUBSCRIPTION',
      amount: 30_000,
      dayOfMonth: 21,
    });
    const insurance = await createRule(tokenA, {
      type: 'expense',
      category: 'MEDICAL',
      amount: 65_000,
      dayOfMonth: 8,
    });
    const gym = await createRule(tokenA, {
      type: 'expense',
      category: 'TRANSPORT',
      amount: 7_000,
      dayOfMonth: 28,
    });
    // 규칙을 지운 발생분: 일반 내역(isRecurring: false)으로 남습니다.
    const removed = await createRule(tokenA, {
      type: 'expense',
      category: 'SHOPPING',
      amount: 800,
      dayOfMonth: 3,
    });

    ids.salary = `recurring:${salary.id}:2026-12`;
    ids.allowance = `recurring:${allowance.id}:2026-12`;
    ids.interest = `recurring:${interest.id}:2026-12`;
    ids.shopping = `recurring:${shopping.id}:2026-12`;
    ids.phone = `recurring:${phone.id}:2026-12`;
    ids.internet = `recurring:${internet.id}:2026-12`;
    ids.insurance = (await putOccurrence(tokenA, insurance.id, '2026-12', { amount: 70_000 })).id;
    ids.gym = (await putOccurrence(tokenA, gym.id, '2026-12', { amount: 8_000 })).id;
    ids.orphan = (await putOccurrence(tokenA, removed.id, '2026-12', { amount: 900 })).id;
    await http().delete(`/api/recurring/${removed.id}`).set(auth(tokenA)).expect(204);

    // 일반 내역
    ids.food = (
      await createTransaction(tokenA, {
        type: 'expense',
        date: '2026-12-11',
        category: 'FOOD',
        amount: 12_000,
      })
    ).id;
    ids.sideIncome = (
      await createTransaction(tokenA, {
        type: 'income',
        date: '2026-12-03',
        category: 'SIDE_INCOME',
        amount: 100_000,
      })
    ).id;

    // 사용자 B, 예산 시작일 25: 2026-12 예산 월은 2026-11-25 ~ 2026-12-24
    await http()
      .put('/api/budgets/settings')
      .set(auth(tokenB))
      .send(withCategoryId(tokenB, { cycleStartDay: 25 }))
      .expect(200)
      .expect(legacyResponse);
    await createRule(tokenB, {
      type: 'income',
      category: 'SALARY',
      amount: 1_000_000,
      dayOfMonth: 26,
    });
    await createRule(tokenB, { type: 'expense', category: 'FOOD', amount: 20_000, dayOfMonth: 24 });
    await createTransaction(tokenB, {
      type: 'expense',
      date: '2026-11-30',
      category: 'FOOD',
      amount: 3_000,
    });
    await createTransaction(tokenB, {
      type: 'income',
      date: '2026-12-01',
      category: 'REFUND',
      amount: 400,
    });
  });

  afterAll(async () => {
    // 규칙, 건너뛰기, 내역은 onDelete: Cascade로 사용자와 함께 지워집니다.
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  describe('준비한 데이터', () => {
    it('기본값(모두 true)은 지난 날, 오늘, 예정, 수정해서 저장한 반복 항목과 일반 내역을 모두 준다', async () => {
      await expect(listNames(MONTH)).resolves.toEqual(
        names(...INCOME_RECURRING, ...INCOME_NORMAL, ...EXPENSE_RECURRING, ...EXPENSE_NORMAL),
      );
      const rows = await list(tokenA, MONTH);
      const byName = (name: string) => rows.find((row) => row.id === ids[name])!;
      expect(byName('salary')).toMatchObject({ isRecurring: true, isUpcoming: false });
      expect(byName('allowance')).toMatchObject({ isRecurring: true, isUpcoming: false });
      expect(byName('interest')).toMatchObject({ isRecurring: true, isUpcoming: true });
      expect(byName('internet')).toMatchObject({ isRecurring: true, isUpcoming: true });
      expect(byName('insurance')).toMatchObject({
        isRecurring: true,
        isUpcoming: false,
        recurringMonth: '2026-12',
      });
      expect(byName('gym')).toMatchObject({ isRecurring: true, date: '2026-12-28' });
      expect(byName('orphan')).toMatchObject({ isRecurring: false, recurringRuleId: null });

      await expect(summary(tokenA, MONTH)).resolves.toMatchObject({
        incomeTotal: 3_340_000,
        expenseTotal: 680_900,
        balance: 3_340_000 - 680_900,
      });
    });

    it('명시적으로 true를 보내도 기본값과 같다', async () => {
      const query = { ...MONTH, includeRecurringExpense: 'true', includeRecurringIncome: 'true' };
      await expect(list(tokenA, query)).resolves.toEqual(await list(tokenA, MONTH));
      await expect(summary(tokenA, query)).resolves.toEqual(await summary(tokenA, MONTH));
    });
  });

  describe('includeRecurringExpense=false (고정 지출 포함 끔)', () => {
    const query = { ...MONTH, includeRecurringExpense: 'false' };

    it('목록에서 지난 날, 오늘, 예정 반복 지출과 수정해서 저장한 발생분을 모두 빼고 일반 지출과 모든 수입은 남긴다', async () => {
      await expect(listNames(query)).resolves.toEqual(
        names(...INCOME_RECURRING, ...INCOME_NORMAL, ...EXPENSE_NORMAL),
      );
    });

    it('요약의 expenseTotal, balance, byCategory, byDate에서 반복 지출을 뺀다', async () => {
      const base = await summary(tokenA, MONTH);
      await expect(summary(tokenA, query)).resolves.toEqual({
        ...base,
        incomeTotal: 3_340_000,
        expenseTotal: 12_900,
        balance: 3_340_000 - 12_900,
        byCategory: [
          { type: 'income', category: 'SALARY', total: 3_000_000 },
          { type: 'income', category: 'ALLOWANCE', total: 200_000 },
          { type: 'income', category: 'SIDE_INCOME', total: 100_000 },
          { type: 'income', category: 'INTEREST', total: 40_000 },
          { type: 'expense', category: 'FOOD', total: 12_000 },
          { type: 'expense', category: 'SHOPPING', total: 900 },
        ],
        byDate: [
          { date: '2026-12-03', income: 100_000, expense: 900 },
          { date: '2026-12-10', income: 3_000_000, expense: 0 },
          { date: '2026-12-11', income: 0, expense: 12_000 },
          { date: '2026-12-12', income: 200_000, expense: 0 },
          { date: '2026-12-25', income: 40_000, expense: 0 },
        ],
      });
    });

    it('from/to 범위의 다른 달에서도 반복 지출을 뺀다', async () => {
      const rows = await list(tokenA, {
        from: '2026-11-01',
        to: '2026-12-31',
        today: TODAY,
        includeRecurringExpense: 'false',
      });
      expect(rows.filter((row) => row.type === 'expense' && row.isRecurring)).toEqual([]);
      expect(rows.filter((row) => row.type === 'income' && row.isRecurring)).toHaveLength(6);
    });
  });

  describe('includeRecurringIncome=false (고정 수입 포함 끔)', () => {
    const query = { ...MONTH, includeRecurringIncome: 'false' };

    it('목록에서 지난 날(12-10 월급), 오늘, 예정 반복 수입을 모두 빼고 일반 수입과 모든 지출은 남긴다', async () => {
      await expect(listNames(query)).resolves.toEqual(
        names(...INCOME_NORMAL, ...EXPENSE_RECURRING, ...EXPENSE_NORMAL),
      );
    });

    it('요약의 incomeTotal, balance, byCategory, byDate에서 반복 수입을 뺀다', async () => {
      const base = await summary(tokenA, MONTH);
      await expect(summary(tokenA, query)).resolves.toEqual({
        ...base,
        incomeTotal: 100_000,
        expenseTotal: 680_900,
        balance: 100_000 - 680_900,
        byCategory: [
          { type: 'income', category: 'SIDE_INCOME', total: 100_000 },
          { type: 'expense', category: 'SHOPPING', total: 500_900 },
          { type: 'expense', category: 'SUBSCRIPTION', total: 90_000 },
          { type: 'expense', category: 'MEDICAL', total: 70_000 },
          { type: 'expense', category: 'FOOD', total: 12_000 },
          { type: 'expense', category: 'TRANSPORT', total: 8_000 },
        ],
        byDate: [
          { date: '2026-12-03', income: 100_000, expense: 900 },
          { date: '2026-12-05', income: 0, expense: 500_000 },
          { date: '2026-12-08', income: 0, expense: 70_000 },
          { date: '2026-12-11', income: 0, expense: 12_000 },
          { date: '2026-12-12', income: 0, expense: 60_000 },
          { date: '2026-12-21', income: 0, expense: 30_000 },
          { date: '2026-12-28', income: 0, expense: 8_000 },
        ],
      });
    });
  });

  describe('둘 다 false', () => {
    const query = { ...MONTH, includeRecurringExpense: 'false', includeRecurringIncome: 'false' };

    it('일반 내역(규칙이 지워진 발생분 포함)만 남는다', async () => {
      await expect(listNames(query)).resolves.toEqual(names(...INCOME_NORMAL, ...EXPENSE_NORMAL));
      const rows = await list(tokenA, query);
      expect(rows.every((row) => !row.isRecurring)).toBe(true);
    });

    it('요약도 일반 내역만 집계한다', async () => {
      const base = await summary(tokenA, MONTH);
      await expect(summary(tokenA, query)).resolves.toEqual({
        ...base,
        incomeTotal: 100_000,
        expenseTotal: 12_900,
        balance: 87_100,
        byCategory: [
          { type: 'income', category: 'SIDE_INCOME', total: 100_000 },
          { type: 'expense', category: 'FOOD', total: 12_000 },
          { type: 'expense', category: 'SHOPPING', total: 900 },
        ],
        byDate: [
          { date: '2026-12-03', income: 100_000, expense: 900 },
          { date: '2026-12-11', income: 0, expense: 12_000 },
        ],
      });
    });
  });

  describe('includeUpcoming과 함께 (AND)', () => {
    it('includeUpcoming=false만 보내면 기존처럼 isUpcoming 예정 항목만 빠지고 수정해서 저장한 미래 발생분은 남는다', async () => {
      const query = { ...MONTH, includeUpcoming: 'false' };
      await expect(listNames(query)).resolves.toEqual(
        names(
          'salary',
          'allowance',
          ...INCOME_NORMAL,
          'shopping',
          'phone',
          'insurance',
          'gym',
          ...EXPENSE_NORMAL,
        ),
      );
      await expect(summary(tokenA, query)).resolves.toMatchObject({
        incomeTotal: 3_300_000,
        expenseTotal: 650_900,
      });
    });

    it('includeUpcoming=false와 includeRecurringIncome=false를 함께 보내면 둘 다 통과한 항목만 남는다', async () => {
      const query = { ...MONTH, includeUpcoming: 'false', includeRecurringIncome: 'false' };
      await expect(listNames(query)).resolves.toEqual(
        names(...INCOME_NORMAL, 'shopping', 'phone', 'insurance', 'gym', ...EXPENSE_NORMAL),
      );
      await expect(summary(tokenA, query)).resolves.toMatchObject({
        incomeTotal: 100_000,
        expenseTotal: 650_900,
        balance: 100_000 - 650_900,
      });
    });

    it('includeUpcoming=false와 includeRecurringExpense=false를 함께 보내면 둘 다 통과한 항목만 남는다', async () => {
      const query = { ...MONTH, includeUpcoming: 'false', includeRecurringExpense: 'false' };
      await expect(listNames(query)).resolves.toEqual(
        names('salary', 'allowance', ...INCOME_NORMAL, ...EXPENSE_NORMAL),
      );
      await expect(summary(tokenA, query)).resolves.toMatchObject({
        incomeTotal: 3_300_000,
        expenseTotal: 12_900,
      });
    });

    it('모든 조합에서 목록 합계와 요약 합계가 같다', async () => {
      for (const includeUpcoming of ['true', 'false']) {
        for (const includeRecurringExpense of ['true', 'false']) {
          for (const includeRecurringIncome of ['true', 'false']) {
            const query = {
              ...MONTH,
              includeUpcoming,
              includeRecurringExpense,
              includeRecurringIncome,
            };
            const rows = await list(tokenA, query);
            const sum = (type: string) =>
              rows.filter((t) => t.type === type).reduce((total, t) => total + t.amount, 0);
            await expect(summary(tokenA, query)).resolves.toMatchObject({
              incomeTotal: sum('income'),
              expenseTotal: sum('expense'),
              balance: sum('income') - sum('expense'),
            });
          }
        }
      }
    });
  });

  describe('예산 시작일 25 (사용자 B)', () => {
    it('기간(2026-11-25 ~ 2026-12-24)은 예산 시작일로 정하고 필터는 그 기간에 적용된다', async () => {
      const query = { month: '2026-12', today: TODAY };
      await expect(summary(tokenB, query)).resolves.toMatchObject({
        cycleStartDay: 25,
        period: { from: '2026-11-25', to: '2026-12-24' },
        incomeTotal: 1_000_400,
        expenseTotal: 23_000,
      });
      await expect(
        summary(tokenB, { ...query, includeRecurringIncome: 'false' }),
      ).resolves.toMatchObject({
        period: { from: '2026-11-25', to: '2026-12-24' },
        incomeTotal: 400,
        expenseTotal: 23_000,
        byDate: [
          { date: '2026-11-30', income: 0, expense: 3_000 },
          { date: '2026-12-01', income: 400, expense: 0 },
          { date: '2026-12-24', income: 0, expense: 20_000 },
        ],
      });
      await expect(
        summary(tokenB, { ...query, includeRecurringExpense: 'false' }),
      ).resolves.toMatchObject({ incomeTotal: 1_000_400, expenseTotal: 3_000 });
    });
  });

  describe('검증', () => {
    async function expect400(req: request.Test, message: string): Promise<void> {
      const res = await req.expect(400);
      const body = res.body as ErrorBody;
      const messages = Array.isArray(body.message) ? body.message : [body.message];
      expect(messages).toContain(message);
    }

    const cases = (['includeRecurringExpense', 'includeRecurringIncome'] as const).flatMap((name) =>
      ['yes', '1', '0', '', 'TRUE', 'False'].map((value) => [name, value] as const),
    );

    it.each(cases)('%s=%j → 400 (목록, 요약 모두)', async (name, value) => {
      const query = { ...MONTH, [name]: value };
      await expect400(
        http().get('/api/transactions').query(query).set(auth(tokenA)),
        MESSAGES[name],
      );
      await expect400(
        http().get('/api/summary/monthly').query(query).set(auth(tokenA)),
        MESSAGES[name],
      );
    });

    it('includeUpcoming의 검증은 그대로다', async () => {
      for (const value of ['yes', '1', '']) {
        await expect400(
          http()
            .get('/api/summary/monthly')
            .query({ ...MONTH, includeUpcoming: value })
            .set(auth(tokenA)),
          MESSAGES.includeUpcoming,
        );
      }
    });
  });
});
