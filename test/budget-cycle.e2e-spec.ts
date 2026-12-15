import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { BUDGET_MESSAGES } from '../src/budgets/budgets.constants';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  CategoryTotalBody,
  legacySummary,
  registerCategories,
  withCategoryId,
} from './helpers/categories';

interface Period {
  from: string;
  to: string;
}

interface SummaryBody {
  month: string;
  incomeTotal: number;
  expenseTotal: number;
  balance: number;
  byCategory: { type: string; category: string; total: number }[];
  byDate: { date: string; income: number; expense: number }[];
  cycleStartDay: number;
  period: Period;
}

interface BudgetBody {
  month: string;
  amount: number | null;
  isInherited: boolean;
  sourceMonth: string | null;
  cycleStartDay: number;
  period: Period;
}

interface ErrorBody {
  statusCode: number;
  message: string | string[];
}

/**
 * 예산 시작일(cycleStartDay)과 예산 기간.
 * 실제 DB(DATABASE_URL)에 사용자 둘을 만들고 내역을 넣었다가 지웁니다.
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('예산 시작일과 예산 기간 (e2e)', () => {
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

  async function summary(token: string, month: string): Promise<SummaryBody> {
    const res = await http()
      .get('/api/summary/monthly')
      .query({ month })
      .set(auth(token))
      .expect(200);
    // byCategory를 옛 코드 모양({ type, category, total })으로 바꿔 비교합니다.
    return legacySummary(res.body as { byCategory: CategoryTotalBody[] }) as unknown as SummaryBody;
  }

  async function getBudget(token: string, month: string): Promise<BudgetBody> {
    const res = await http().get('/api/budgets').query({ month }).set(auth(token)).expect(200);
    return res.body as BudgetBody;
  }

  async function getSettings(token: string): Promise<{ cycleStartDay: number }> {
    const res = await http().get('/api/budgets/settings').set(auth(token)).expect(200);
    return res.body as { cycleStartDay: number };
  }

  async function putSettings(token: string, cycleStartDay: number) {
    const res = await http()
      .put('/api/budgets/settings')
      .set(auth(token))
      .send({ cycleStartDay })
      .expect(200);
    return res.body as { cycleStartDay: number };
  }

  async function expect400(req: request.Test, message: string): Promise<void> {
    const res = await req.expect(400);
    const body = res.body as ErrorBody;
    const messages = Array.isArray(body.message) ? body.message : [body.message];
    expect(messages).toContain(message);
  }

  /**
   * 두 사용자 모두에게 같은 내역을 넣습니다. 금액이 자릿수마다 달라서 합계만 보고도
   * 어떤 날짜가 들어갔는지 알 수 있습니다.
   */
  const inputs = [
    { type: 'expense', date: '2026-11-24', category: 'FOOD', amount: 1 },
    { type: 'expense', date: '2026-11-25', category: 'FOOD', amount: 10 },
    { type: 'income', date: '2026-11-25', category: 'SALARY', amount: 5000 },
    { type: 'expense', date: '2026-12-01', category: 'FOOD', amount: 100 },
    { type: 'expense', date: '2026-12-24', category: 'TRANSPORT', amount: 1000 },
    { type: 'expense', date: '2026-12-25', category: 'FOOD', amount: 10000 },
    { type: 'expense', date: '2026-12-31', category: 'FOOD', amount: 100000 },
  ];

  /** 시작일 1일 때 2026-12 요약 (12-01 ~ 12-31) */
  const DEC_BY_CALENDAR = {
    month: '2026-12',
    incomeTotal: 0,
    expenseTotal: 111100,
    balance: -111100,
    byCategory: [
      { type: 'expense', category: 'FOOD', total: 110100 },
      { type: 'expense', category: 'TRANSPORT', total: 1000 },
    ],
    byDate: [
      { date: '2026-12-01', income: 0, expense: 100 },
      { date: '2026-12-24', income: 0, expense: 1000 },
      { date: '2026-12-25', income: 0, expense: 10000 },
      { date: '2026-12-31', income: 0, expense: 100000 },
    ],
    cycleStartDay: 1,
    period: { from: '2026-12-01', to: '2026-12-31' },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    [tokenA, tokenB] = await Promise.all(emails.map(signup));
    for (const token of [tokenA, tokenB]) {
      for (const input of inputs) {
        await http()
          .post('/api/transactions')
          .set(auth(token))
          .send(withCategoryId(token, input))
          .expect(201);
      }
    }
  });

  afterAll(async () => {
    // 거래 내역과 예산은 onDelete: Cascade로 사용자와 함께 지워집니다.
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  describe('마이그레이션', () => {
    it('budget_cycle_start_day 마이그레이션이 적용되어 있다', async () => {
      const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM _prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      expect(rows.map((row) => row.migration_name)).toEqual(
        expect.arrayContaining([expect.stringMatching(/_budget_cycle_start_day$/)]),
      );
    });

    it('새 사용자는 DB 기본값 1이다', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: emails[0] } });
      expect(user.budgetCycleStartDay).toBe(1);
    });

    it.each([0, 29, -1])('DB도 시작일 %p를 막는다 (CHECK 제약)', async (value) => {
      await expect(
        prisma.user.update({
          where: { email: emails[1] },
          data: { budgetCycleStartDay: value },
        }),
      ).rejects.toThrow();
    });
  });

  describe('인증', () => {
    it.each([
      ['get', '/api/budgets/settings'],
      ['put', '/api/budgets/settings'],
    ] as const)('%s %s는 토큰이 없으면 401', async (method, path) => {
      await http()[method](path).send({ cycleStartDay: 25 }).expect(401);
    });
  });

  describe('기본값 1', () => {
    it('설정을 조회하면 1이다', async () => {
      await expect(getSettings(tokenA)).resolves.toEqual({ cycleStartDay: 1 });
    });

    it('요약은 그 달 1일 ~ 말일을 집계한다', async () => {
      await expect(summary(tokenA, '2026-12')).resolves.toEqual(DEC_BY_CALENDAR);
    });

    it('예산 응답에 시작일과 기간이 들어 있다', async () => {
      await expect(getBudget(tokenA, '2026-12')).resolves.toEqual({
        month: '2026-12',
        amount: null,
        isInherited: false,
        sourceMonth: null,
        cycleStartDay: 1,
        period: { from: '2026-12-01', to: '2026-12-31' },
      });
    });
  });

  describe('시작일 25로 변경', () => {
    beforeAll(async () => {
      await expect(putSettings(tokenA, 25)).resolves.toEqual({ cycleStartDay: 25 });
    });

    it('설정을 조회하면 25다', async () => {
      await expect(getSettings(tokenA)).resolves.toEqual({ cycleStartDay: 25 });
    });

    it('2026-12 요약은 11-25 ~ 12-24를 집계한다 (11-25, 12-24 포함, 11-24, 12-25 제외)', async () => {
      await expect(summary(tokenA, '2026-12')).resolves.toEqual({
        month: '2026-12',
        incomeTotal: 5000,
        expenseTotal: 1110,
        balance: 3890,
        byCategory: [
          { type: 'income', category: 'SALARY', total: 5000 },
          { type: 'expense', category: 'TRANSPORT', total: 1000 },
          { type: 'expense', category: 'FOOD', total: 110 },
        ],
        // 두 달에 걸칩니다.
        byDate: [
          { date: '2026-11-25', income: 5000, expense: 10 },
          { date: '2026-12-01', income: 0, expense: 100 },
          { date: '2026-12-24', income: 0, expense: 1000 },
        ],
        cycleStartDay: 25,
        period: { from: '2026-11-25', to: '2026-12-24' },
      });
    });

    it('12-25부터는 다음 예산 월(2027-01)로 넘어간다 (해 넘김)', async () => {
      await expect(summary(tokenA, '2027-01')).resolves.toMatchObject({
        expenseTotal: 110000,
        incomeTotal: 0,
        period: { from: '2026-12-25', to: '2027-01-24' },
      });
    });

    it('11-24는 2026-11 예산 월에 들어간다', async () => {
      await expect(summary(tokenA, '2026-11')).resolves.toMatchObject({
        expenseTotal: 1,
        period: { from: '2026-10-25', to: '2026-11-24' },
      });
    });

    it('요약 합계는 같은 기간의 목록(from/to) 합계와 같다', async () => {
      const body = await summary(tokenA, '2026-12');
      const res = await http()
        .get('/api/transactions')
        .query(body.period)
        .set(auth(tokenA))
        .expect(200);
      const rows = res.body as { type: string; amount: number }[];
      const sum = (type: string) =>
        rows.filter((t) => t.type === type).reduce((total, t) => total + t.amount, 0);
      expect({ incomeTotal: sum('income'), expenseTotal: sum('expense') }).toEqual({
        incomeTotal: body.incomeTotal,
        expenseTotal: body.expenseTotal,
      });
    });

    it('예산 응답에 새 기간이 들어 있다', async () => {
      await http()
        .put('/api/budgets/2026-12')
        .set(auth(tokenA))
        .send({ amount: 300000 })
        .expect(200);

      await expect(getBudget(tokenA, '2026-12')).resolves.toEqual({
        month: '2026-12',
        amount: 300000,
        isInherited: false,
        sourceMonth: '2026-12',
        cycleStartDay: 25,
        period: { from: '2026-11-25', to: '2026-12-24' },
      });
      await expect(getBudget(tokenA, '2026-01')).resolves.toMatchObject({
        period: { from: '2025-12-25', to: '2026-01-24' },
      });
    });
  });

  describe('검증', () => {
    it.each([0, 29, -1, 1.5, '25', 'abc', null, true])(
      'cycleStartDay %p는 400이고 값이 바뀌지 않는다',
      async (cycleStartDay) => {
        await expect400(
          http().put('/api/budgets/settings').set(auth(tokenA)).send({ cycleStartDay }),
          BUDGET_MESSAGES.cycleStartDay,
        );
        await expect(getSettings(tokenA)).resolves.toEqual({ cycleStartDay: 25 });
      },
    );

    it('cycleStartDay가 없으면 400', async () => {
      await expect400(
        http().put('/api/budgets/settings').set(auth(tokenA)).send({}),
        BUDGET_MESSAGES.cycleStartDay,
      );
    });

    it('DTO에 없는 필드는 400', async () => {
      await http()
        .put('/api/budgets/settings')
        .set(auth(tokenA))
        .send({ cycleStartDay: 10, amount: 1000 })
        .expect(400);
      await expect(getSettings(tokenA)).resolves.toEqual({ cycleStartDay: 25 });
    });

    it.each([2, 28])('경계값 %p는 받는다', async (cycleStartDay) => {
      await expect(putSettings(tokenB, cycleStartDay)).resolves.toEqual({ cycleStartDay });
      await expect(getBudget(tokenB, '2028-03')).resolves.toMatchObject({
        cycleStartDay,
        period:
          cycleStartDay === 2
            ? { from: '2028-02-02', to: '2028-03-01' }
            : { from: '2028-02-28', to: '2028-03-27' },
      });
      await putSettings(tokenB, 1);
    });
  });

  describe('사용자 분리', () => {
    it('A의 시작일은 B의 설정, 요약, 예산에 영향을 주지 않는다', async () => {
      await expect(getSettings(tokenA)).resolves.toEqual({ cycleStartDay: 25 });

      await expect(getSettings(tokenB)).resolves.toEqual({ cycleStartDay: 1 });
      await expect(summary(tokenB, '2026-12')).resolves.toEqual(DEC_BY_CALENDAR);
      await expect(getBudget(tokenB, '2026-12')).resolves.toEqual({
        month: '2026-12',
        amount: null,
        isInherited: false,
        sourceMonth: null,
        cycleStartDay: 1,
        period: { from: '2026-12-01', to: '2026-12-31' },
      });
    });

    it('B가 시작일을 바꿔도 A는 그대로다', async () => {
      await putSettings(tokenB, 10);
      await expect(summary(tokenA, '2026-12')).resolves.toMatchObject({
        cycleStartDay: 25,
        period: { from: '2026-11-25', to: '2026-12-24' },
      });
      await putSettings(tokenB, 1);
    });
  });

  describe('다시 1로 변경', () => {
    it('요약이 처음과 똑같이 돌아온다', async () => {
      await expect(putSettings(tokenA, 1)).resolves.toEqual({ cycleStartDay: 1 });
      await expect(summary(tokenA, '2026-12')).resolves.toEqual(DEC_BY_CALENDAR);
    });
  });
});
