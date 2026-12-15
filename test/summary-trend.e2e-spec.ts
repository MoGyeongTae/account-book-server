import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { MESSAGES } from '../src/transactions/transactions.constants';
import {
  CategoryTotalBody,
  legacySummary,
  registerCategories,
  withCategoryId,
} from './helpers/categories';

interface CategoryTotal {
  type: string;
  category: string;
  total: number;
}

interface SummaryBody {
  month: string;
  incomeTotal: number;
  expenseTotal: number;
  balance: number;
  byCategory: CategoryTotal[];
  cycleStartDay: number;
  period: { from: string; to: string };
}

interface TrendItem {
  month: string;
  period: { from: string; to: string };
  incomeTotal: number;
  expenseTotal: number;
  balance: number;
  budgetAmount: number | null;
  byCategory: CategoryTotal[];
}

interface TrendBody {
  endMonth: string;
  months: number;
  cycleStartDay: number;
  items: TrendItem[];
  stats: {
    averageExpense: number;
    maxExpenseMonth: { month: string; expenseTotal: number } | null;
    minExpenseMonth: { month: string; expenseTotal: number } | null;
    budgetTrackedMonths: number;
    budgetAchievedMonths: number;
  };
}

interface ErrorBody {
  statusCode: number;
  message: string | string[];
  error: string;
}

type Query = Record<string, string>;

/**
 * GET /api/summary/trend.
 * 실제 DB(DATABASE_URL)에 사용자 셋을 만들고 규칙, 내역, 예산을 넣었다가 지웁니다.
 * 날짜에 따라 결과가 바뀌지 않도록 today를 항상 직접 보냅니다(2026-12-12).
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('월별 추이 GET /api/summary/trend (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const emails = [0, 1, 2].map(() => `e2e-${randomUUID()}@example.com`);
  /** A: 예산 시작일 25, 반복 규칙·예산 있음. B: 시작일 1, 연도 경계 데이터. C: 빈 계정 */
  let tokenA: string;
  let tokenB: string;
  let tokenC: string;

  const TODAY = '2026-12-12';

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

  async function createRule(token: string, input: object): Promise<string> {
    const res = await http()
      .post('/api/recurring')
      .set(auth(token))
      .send(withCategoryId(token, input))
      .expect(201);
    return (res.body as { id: string }).id;
  }

  async function createTransaction(
    token: string,
    type: 'income' | 'expense',
    date: string,
    category: string,
    amount: number,
  ): Promise<void> {
    await http()
      .post('/api/transactions')
      .set(auth(token))
      .send(withCategoryId(token, { type, date, category, amount }))
      .expect(201);
  }

  async function setBudget(token: string, month: string, amount: number | null): Promise<void> {
    await http().put(`/api/budgets/${month}`).set(auth(token)).send({ amount }).expect(200);
  }

  async function trend(token: string, query: Query): Promise<TrendBody> {
    const res = await http().get('/api/summary/trend').query(query).set(auth(token)).expect(200);
    // byCategory를 옛 코드 모양({ type, category, total })으로 바꿔 비교합니다.
    const body = res.body as { items: { byCategory: CategoryTotalBody[] }[] };
    return {
      ...body,
      items: body.items.map((item) => legacySummary(item)),
    } as unknown as TrendBody;
  }

  async function monthly(token: string, query: Query): Promise<SummaryBody> {
    const res = await http().get('/api/summary/monthly').query(query).set(auth(token)).expect(200);
    return legacySummary(res.body as { byCategory: CategoryTotalBody[] }) as unknown as SummaryBody;
  }

  /** 추이의 모든 달이 같은 필터의 월별 요약과 정확히 같은지 확인합니다. */
  async function expectMatchesMonthly(token: string, query: Query): Promise<TrendBody> {
    const body = await trend(token, query);
    const filters: Query = { ...query };
    delete filters.month;
    delete filters.months;
    for (const item of body.items) {
      const summary = await monthly(token, { ...filters, month: item.month });
      expect({ month: item.month, ...pickSummary(item) }).toEqual({
        month: item.month,
        ...pickSummary(summary),
      });
      expect(body.cycleStartDay).toBe(summary.cycleStartDay);
    }
    return body;
  }

  const pickSummary = (value: SummaryBody | TrendItem) => ({
    period: value.period,
    incomeTotal: value.incomeTotal,
    expenseTotal: value.expenseTotal,
    balance: value.balance,
    byCategory: value.byCategory,
  });

  const FILTER_COMBOS: Query[] = ['true', 'false'].flatMap((includeUpcoming) =>
    ['true', 'false'].flatMap((includeRecurringExpense) =>
      ['true', 'false'].map((includeRecurringIncome) => ({
        includeUpcoming,
        includeRecurringExpense,
        includeRecurringIncome,
      })),
    ),
  );

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    [tokenA, tokenB, tokenC] = await Promise.all(emails.map(signup));

    // ── 사용자 A: 예산 시작일 25 → 2026-12 예산 월은 2026-11-25 ~ 2026-12-24 ──
    await http()
      .put('/api/budgets/settings')
      .set(auth(tokenA))
      .send({ cycleStartDay: 25 })
      .expect(200);
    // 매달 25일 월급: 기간 첫날이라 다음 예산 월에 들어갑니다(2026-12-25분은 2027-01).
    await createRule(tokenA, {
      type: 'income',
      category: 'SALARY',
      amount: 2_000_000,
      dayOfMonth: 25,
      startMonth: '2026-01',
    });
    // 매달 24일 인터넷(기간 마지막 날). 2026-09는 건너뛰고 2026-10은 55,000으로 수정해서 저장합니다.
    const internet = await createRule(tokenA, {
      type: 'expense',
      category: 'SUBSCRIPTION',
      amount: 50_000,
      dayOfMonth: 24,
      startMonth: '2026-08',
    });
    await http()
      .delete(`/api/recurring/${internet}/occurrences/2026-09`)
      .set(auth(tokenA))
      .expect(204);
    await http()
      .put(`/api/recurring/${internet}/occurrences/2026-10`)
      .set(auth(tokenA))
      .send({ amount: 55_000 })
      .expect(200);
    // 매달 31일(말일로 당김) 헬스장, 2026-10까지
    await createRule(tokenA, {
      type: 'expense',
      category: 'TRANSPORT',
      amount: 30_000,
      dayOfMonth: 31,
      startMonth: '2026-01',
      endMonth: '2026-10',
    });
    // 일반 내역. 06-24와 12-25는 범위(2026-06-25 ~ 2026-12-24) 밖입니다.
    await createTransaction(tokenA, 'expense', '2026-06-24', 'FOOD', 1_111);
    await createTransaction(tokenA, 'expense', '2026-06-25', 'FOOD', 10_000);
    await createTransaction(tokenA, 'expense', '2026-07-24', 'FOOD', 20_000);
    await createTransaction(tokenA, 'expense', '2026-07-25', 'SHOPPING', 5_000);
    await createTransaction(tokenA, 'income', '2026-10-03', 'SIDE_INCOME', 100_000);
    await createTransaction(tokenA, 'expense', '2026-12-20', 'FOOD', 3_000);
    await createTransaction(tokenA, 'expense', '2026-12-24', 'FOOD', 7_000);
    await createTransaction(tokenA, 'expense', '2026-12-25', 'FOOD', 9_999);
    // 예산: 범위 앞에서 정한 값 이월 → 2026-09 변경 → 2026-11 해제
    await setBudget(tokenA, '2026-03', 500_000);
    await setBudget(tokenA, '2026-09', 80_000);
    await setBudget(tokenA, '2026-11', null);

    // ── 사용자 B: 예산 시작일 1, 연도 경계 ──
    await createTransaction(tokenB, 'expense', '2025-08-31', 'FOOD', 999);
    await createTransaction(tokenB, 'expense', '2025-09-01', 'FOOD', 1_000);
    await createTransaction(tokenB, 'expense', '2025-12-31', 'SHOPPING', 2_000);
    await createTransaction(tokenB, 'expense', '2026-01-01', 'SHOPPING', 3_000);
    await createTransaction(tokenB, 'income', '2026-01-15', 'SALARY', 50_000);
    await createTransaction(tokenB, 'expense', '2026-02-28', 'FOOD', 4_000);
    await createTransaction(tokenB, 'expense', '2026-03-01', 'FOOD', 5_000);
    await createRule(tokenB, {
      type: 'expense',
      category: 'SUBSCRIPTION',
      amount: 700,
      dayOfMonth: 30,
      startMonth: '2025-11',
      endMonth: '2026-02',
    });
  });

  afterAll(async () => {
    // 규칙, 건너뛰기, 내역, 예산은 onDelete: Cascade로 사용자와 함께 지워집니다.
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  describe('예산 시작일 25 (사용자 A)', () => {
    const QUERY = { month: '2026-12', today: TODAY };

    it('달마다 전달 25일 ~ 그 달 24일로 나누고 합계, 예산, 통계를 준다', async () => {
      const body = await trend(tokenA, QUERY);
      expect(body).toMatchObject({ endMonth: '2026-12', months: 6, cycleStartDay: 25 });
      expect(
        body.items.map(({ month, period, incomeTotal, expenseTotal, balance, budgetAmount }) => ({
          month,
          period,
          incomeTotal,
          expenseTotal,
          balance,
          budgetAmount,
        })),
      ).toEqual([
        {
          month: '2026-07',
          period: { from: '2026-06-25', to: '2026-07-24' },
          incomeTotal: 2_000_000,
          expenseTotal: 60_000,
          balance: 1_940_000,
          budgetAmount: 500_000,
        },
        {
          month: '2026-08',
          period: { from: '2026-07-25', to: '2026-08-24' },
          incomeTotal: 2_000_000,
          expenseTotal: 85_000,
          balance: 1_915_000,
          budgetAmount: 500_000,
        },
        {
          month: '2026-09',
          period: { from: '2026-08-25', to: '2026-09-24' },
          incomeTotal: 2_000_000,
          expenseTotal: 30_000,
          balance: 1_970_000,
          budgetAmount: 80_000,
        },
        {
          month: '2026-10',
          period: { from: '2026-09-25', to: '2026-10-24' },
          incomeTotal: 2_100_000,
          expenseTotal: 85_000,
          balance: 2_015_000,
          budgetAmount: 80_000,
        },
        {
          month: '2026-11',
          period: { from: '2026-10-25', to: '2026-11-24' },
          incomeTotal: 2_000_000,
          expenseTotal: 80_000,
          balance: 1_920_000,
          budgetAmount: null,
        },
        {
          month: '2026-12',
          period: { from: '2026-11-25', to: '2026-12-24' },
          incomeTotal: 2_000_000,
          expenseTotal: 60_000,
          balance: 1_940_000,
          budgetAmount: null,
        },
      ]);
      expect(body.items[0].byCategory).toEqual([
        { type: 'income', category: 'SALARY', total: 2_000_000 },
        { type: 'expense', category: 'FOOD', total: 30_000 },
        { type: 'expense', category: 'TRANSPORT', total: 30_000 },
      ]);
      expect(body.stats).toEqual({
        averageExpense: Math.round(400_000 / 6),
        // 85,000이 2026-08과 2026-10에 같으면 최근 달
        maxExpenseMonth: { month: '2026-10', expenseTotal: 85_000 },
        minExpenseMonth: { month: '2026-09', expenseTotal: 30_000 },
        budgetTrackedMonths: 4,
        // 2026-10은 85,000 > 80,000으로 초과
        budgetAchievedMonths: 3,
      });
    });

    it('예산 금액은 GET /api/budgets와 같다', async () => {
      const body = await trend(tokenA, QUERY);
      for (const item of body.items) {
        const res = await http()
          .get('/api/budgets')
          .query({ month: item.month })
          .set(auth(tokenA))
          .expect(200);
        expect(item.budgetAmount).toBe((res.body as { amount: number | null }).amount);
      }
    });

    it.each(FILTER_COMBOS)(
      '모든 달이 같은 필터의 GET /api/summary/monthly와 정확히 같다 (%o)',
      async (filters) => {
        await expectMatchesMonthly(tokenA, { ...QUERY, ...filters, months: '12' });
      },
    );

    it('includeUpcoming=false면 today 뒤의 예정 항목만 빠진다(저장된 미래 내역은 남는다)', async () => {
      const body = await trend(tokenA, { ...QUERY, includeUpcoming: 'false' });
      expect(body.items.map((item) => item.expenseTotal)).toEqual([
        60_000, 85_000, 30_000, 85_000, 80_000, 10_000,
      ]);
      expect(body.items.map((item) => item.incomeTotal)).toEqual([
        2_000_000, 2_000_000, 2_000_000, 2_100_000, 2_000_000, 2_000_000,
      ]);
    });

    it('includeRecurringExpense=false면 반복 지출(수정해서 저장한 발생분 포함)을 모든 달에서 뺀다', async () => {
      const body = await trend(tokenA, { ...QUERY, includeRecurringExpense: 'false' });
      expect(body.items.map((item) => item.expenseTotal)).toEqual([30_000, 5_000, 0, 0, 0, 10_000]);
      expect(body.stats).toMatchObject({
        averageExpense: Math.round(45_000 / 6),
        maxExpenseMonth: { month: '2026-07', expenseTotal: 30_000 },
        minExpenseMonth: { month: '2026-08', expenseTotal: 5_000 },
        budgetTrackedMonths: 4,
        budgetAchievedMonths: 4,
      });
    });

    it('includeRecurringIncome=false면 반복 수입을 모든 달에서 뺀다', async () => {
      const body = await trend(tokenA, { ...QUERY, includeRecurringIncome: 'false' });
      expect(body.items.map((item) => item.incomeTotal)).toEqual([0, 0, 0, 100_000, 0, 0]);
      expect(body.items.map((item) => item.expenseTotal)).toEqual([
        60_000, 85_000, 30_000, 85_000, 80_000, 60_000,
      ]);
    });

    it('months는 달마다 쿼리하지 않는다: 2개월과 12개월의 DB 쿼리 수가 같다', async () => {
      const methods = [
        [prisma.user, 'findUnique'],
        [prisma.transaction, 'groupBy'],
        [prisma.transaction, 'findMany'],
        [prisma.recurringRule, 'findMany'],
        [prisma.recurringSkip, 'findMany'],
        [prisma.monthlyBudget, 'findFirst'],
        [prisma.monthlyBudget, 'findMany'],
      ] as const;
      const spies = methods.map(([delegate, name]) =>
        jest.spyOn(delegate as unknown as Record<string, () => unknown>, name),
      );
      const count = () => spies.reduce((total, spy) => total + spy.mock.calls.length, 0);
      try {
        await trend(tokenA, { ...QUERY, months: '2' });
        const forTwo = count();
        spies.forEach((spy) => spy.mockClear());
        await trend(tokenA, { ...QUERY, months: '12' });
        expect(count()).toBe(forTwo);
        // 사용자 1, GROUP BY 1, 규칙 1, 저장된 발생분 1, 건너뛰기 1, 예산 2
        expect(forTwo).toBe(7);
      } finally {
        spies.forEach((spy) => spy.mockRestore());
      }
    });
  });

  describe('예산 시작일 1 (사용자 B)', () => {
    it('months를 빼면 6개월이고, 연도 경계(2026-02)는 2025-09 ~ 2026-02', async () => {
      const body = await expectMatchesMonthly(tokenB, { month: '2026-02', today: TODAY });
      expect(body).toMatchObject({ endMonth: '2026-02', months: 6, cycleStartDay: 1 });
      expect(body.items.map((item) => item.month)).toEqual([
        '2025-09',
        '2025-10',
        '2025-11',
        '2025-12',
        '2026-01',
        '2026-02',
      ]);
      expect(body.items[0].period).toEqual({ from: '2025-09-01', to: '2025-09-30' });
      expect(body.items[5].period).toEqual({ from: '2026-02-01', to: '2026-02-28' });
      // 반복 지출 700은 11월 30일, 12월 30일, 1월 30일, 2월 28일(말일)
      expect(body.items.map((item) => item.expenseTotal)).toEqual([
        1_000, 0, 700, 2_700, 3_700, 4_700,
      ]);
      expect(body.items.map((item) => item.incomeTotal)).toEqual([0, 0, 0, 0, 50_000, 0]);
      expect(body.stats).toEqual({
        averageExpense: Math.round(12_800 / 6),
        maxExpenseMonth: { month: '2026-02', expenseTotal: 4_700 },
        minExpenseMonth: { month: '2025-11', expenseTotal: 700 },
        budgetTrackedMonths: 0,
        budgetAchievedMonths: 0,
      });
    });

    it('2026-12, 6개월 → 2026-07 ~ 2026-12', async () => {
      const body = await trend(tokenB, { month: '2026-12', months: '6', today: TODAY });
      expect(body.items.map((item) => item.month)).toEqual([
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
        '2026-12',
      ]);
    });

    it('months 2와 12', async () => {
      const two = await expectMatchesMonthly(tokenB, {
        month: '2026-03',
        months: '2',
        today: TODAY,
      });
      expect(two.items.map((item) => [item.month, item.expenseTotal])).toEqual([
        ['2026-02', 4_700],
        ['2026-03', 5_000],
      ]);

      const twelve = await expectMatchesMonthly(tokenB, {
        month: '2026-03',
        months: '12',
        today: TODAY,
      });
      expect(twelve.months).toBe(12);
      expect(twelve.items[0]).toMatchObject({ month: '2025-04', expenseTotal: 0 });
      expect(twelve.items[4]).toMatchObject({ month: '2025-08', expenseTotal: 999 });
      expect(twelve.items[11]).toMatchObject({ month: '2026-03', expenseTotal: 5_000 });
    });
  });

  describe('빈 계정과 사용자 격리 (사용자 C)', () => {
    it('다른 사용자의 내역, 규칙, 예산은 보이지 않고 통계는 0과 null', async () => {
      const body = await trend(tokenC, { month: '2026-12', months: '12', today: TODAY });
      expect(body.cycleStartDay).toBe(1);
      expect(body.items).toHaveLength(12);
      for (const item of body.items) {
        expect(item).toMatchObject({
          incomeTotal: 0,
          expenseTotal: 0,
          balance: 0,
          budgetAmount: null,
          byCategory: [],
        });
      }
      expect(body.stats).toEqual({
        averageExpense: 0,
        maxExpenseMonth: null,
        minExpenseMonth: null,
        budgetTrackedMonths: 0,
        budgetAchievedMonths: 0,
      });
    });
  });

  describe('검증', () => {
    async function expect400(query: Query, message: string): Promise<void> {
      const res = await http().get('/api/summary/trend').query(query).set(auth(tokenA)).expect(400);
      const body = res.body as ErrorBody;
      expect(body).toMatchObject({ statusCode: 400, error: 'Bad Request' });
      expect(body.message).toEqual([message]);
    }

    it.each(['1', '13', '0', '-6', '6.5', 'abc', ''])('months=%p → 400', async (months) => {
      await expect400({ month: '2026-12', months }, MESSAGES.months);
    });

    it('month가 없거나 형식이 틀리면 월별 요약과 같은 400', async () => {
      for (const query of [{}, { month: '2026-13' }, { month: '2026-1' }]) {
        await expect400(query, MESSAGES.month);
        const monthlyRes = await http()
          .get('/api/summary/monthly')
          .query(query)
          .set(auth(tokenA))
          .expect(400);
        const trendRes = await http()
          .get('/api/summary/trend')
          .query(query)
          .set(auth(tokenA))
          .expect(400);
        expect(trendRes.body).toEqual(monthlyRes.body);
      }
    });

    it.each([
      ['includeUpcoming', 'yes'],
      ['includeRecurringExpense', '1'],
      ['includeRecurringIncome', 'TRUE'],
      ['today', '2026-02-30'],
    ] as const)('%s=%p → 400', async (name, value) => {
      await expect400({ month: '2026-12', [name]: value }, MESSAGES[name]);
    });

    it('알 수 없는 쿼리는 400', async () => {
      await http()
        .get('/api/summary/trend')
        .query({ month: '2026-12', foo: 'bar' })
        .set(auth(tokenA))
        .expect(400);
    });

    it('토큰이 없으면 401', async () => {
      await http().get('/api/summary/trend').query({ month: '2026-12' }).expect(401);
    });
  });
});
