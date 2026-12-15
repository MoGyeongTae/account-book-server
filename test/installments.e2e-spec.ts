import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { INSTALLMENT_MESSAGES } from '../src/installments/installments.constants';
import { PrismaService } from '../src/prisma/prisma.service';
import { legacyResponse, registerCategories, withCategoryId } from './helpers/categories';
import { MESSAGES } from '../src/transactions/transactions.constants';

interface Payment {
  id: string;
  index: number;
  date: string;
  amount: number;
}

interface PlanBody {
  id: string;
  category: string;
  memo: string;
  totalAmount: number;
  totalMonths: number;
  startDate: string;
  endDate: string | null;
  status: 'active' | 'matured' | 'settled';
  settledAt: string | null;
  paidCount: number;
  paidAmount: number;
  remainingCount: number;
  remainingAmount: number;
  nextPayment: Payment | null;
  unpaidInstallments: Payment[];
}

interface ListBody {
  today: string;
  summary: {
    activeCount: number;
    completedCount: number;
    thisMonthTotal: number;
    totalRemainingAmount: number;
  };
  timeline: { month: string; amount: number }[];
  active: PlanBody[];
  completed: PlanBody[];
}

interface TransactionBody {
  id: string;
  type: 'income' | 'expense';
  date: string;
  category: string;
  amount: number;
  memo: string;
  isRecurring: boolean;
  installmentPlanId: string | null;
  installmentIndex: number | null;
  installmentEndIndex: number | null;
  installmentTotalMonths: number | null;
  isPrepaid: boolean;
}

interface PrepayBody {
  plan: PlanBody;
  transaction: TransactionBody;
}

interface ErrorBody {
  statusCode: number;
  message: string | string[];
}

/**
 * 무이자 할부 (/api/installments)와 기존 API(거래 내역, 요약) 연동.
 * 실제 DB(DATABASE_URL)에 사용자 둘을 만들고 할부를 넣었다가 지웁니다(할부와 회차 내역은 사용자와 함께 지워집니다).
 * 날짜에 따라 결과가 바뀌지 않도록 today를 항상 직접 보냅니다(2026-12-15).
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('무이자 할부 (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const emails = [0, 1].map(() => `e2e-${randomUUID()}@example.com`);
  let tokenA: string;
  let tokenB: string;

  const TODAY = '2026-12-15';

  /** 1,200,000원 12개월, 2026-12-10부터 (나누어떨어짐). 선결제 시나리오에 씁니다. */
  let laptop: PlanBody;
  /** 100,000원 3개월, 2026-11-20부터 (나머지 1원은 1회차). 계획 삭제 시나리오에 씁니다. */
  let phone: PlanBody;
  /** 90,000원 3개월, 2027-01-31부터 (말일 당김). 회차 한 건 수정/삭제 시나리오에 씁니다. */
  let clinic: PlanBody;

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

  async function createPlan(token: string, input: object): Promise<PlanBody> {
    const res = await http()
      .post('/api/installments')
      .set(auth(token))
      .send(withCategoryId(token, input))
      .expect(201)
      .expect(legacyResponse);
    return res.body as PlanBody;
  }

  async function listPlans(token: string, today = TODAY): Promise<ListBody> {
    const res = await http()
      .get('/api/installments')
      .query({ today })
      .set(auth(token))
      .expect(200)
      .expect(legacyResponse);
    return res.body as ListBody;
  }

  async function findPlan(id: string, today = TODAY): Promise<PlanBody | undefined> {
    const body = await listPlans(tokenA, today);
    return [...body.active, ...body.completed].find((plan) => plan.id === id);
  }

  function prepay(token: string, id: string, body: object) {
    return http()
      .post(`/api/installments/${id}/prepay`)
      .set(auth(token))
      .send(withCategoryId(token, body));
  }

  async function listTransactions(
    token: string,
    query: Record<string, string>,
  ): Promise<TransactionBody[]> {
    const res = await http()
      .get('/api/transactions')
      .query(query)
      .set(auth(token))
      .expect(200)
      .expect(legacyResponse);
    return res.body as TransactionBody[];
  }

  /** 계획의 회차 내역(회차 오름차순)을 DB에서 바로 읽습니다. */
  async function rowsOf(planId: string) {
    const rows = await prisma.transaction.findMany({
      where: { installmentPlanId: planId },
      orderBy: { installmentIndex: 'asc' },
    });
    return rows.map((row) => ({
      index: row.installmentIndex,
      endIndex: row.installmentEndIndex,
      date: row.date.toISOString().slice(0, 10),
      amount: row.amount,
      isPrepaid: row.isPrepaid,
    }));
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
    if (prisma) {
      await prisma.user.deleteMany({ where: { email: { in: emails } } });
    }
    await app?.close();
  });

  describe('생성', () => {
    it('총액을 개월 수로 나눠 회차마다 실제 지출 내역을 만든다', async () => {
      laptop = await createPlan(tokenA, {
        category: 'SHOPPING',
        totalAmount: 1_200_000,
        totalMonths: 12,
        startDate: '2026-12-10',
        memo: '  노트북  ',
      });

      expect(laptop).toMatchObject({
        category: 'SHOPPING',
        memo: '노트북',
        totalAmount: 1_200_000,
        totalMonths: 12,
        startDate: '2026-12-10',
        endDate: '2027-11-10',
        settledAt: null,
      });
      expect(laptop.paidCount + laptop.remainingCount).toBe(12);
      expect(laptop.paidAmount + laptop.remainingAmount).toBe(1_200_000);

      const rows = await rowsOf(laptop.id);
      expect(rows).toHaveLength(12);
      expect(rows.every((row) => row.amount === 100_000 && !row.isPrepaid)).toBe(true);
      expect(rows.map((row) => row.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(rows[0].date).toBe('2026-12-10');
      expect(rows[11].date).toBe('2027-11-10');
    });

    it('나머지는 1회차에 더한다', async () => {
      phone = await createPlan(tokenA, {
        category: 'FOOD',
        totalAmount: 100_000,
        totalMonths: 3,
        startDate: '2026-11-20',
      });

      expect(await rowsOf(phone.id)).toEqual([
        { index: 1, endIndex: null, date: '2026-11-20', amount: 33_334, isPrepaid: false },
        { index: 2, endIndex: null, date: '2026-12-20', amount: 33_333, isPrepaid: false },
        { index: 3, endIndex: null, date: '2027-01-20', amount: 33_333, isPrepaid: false },
      ]);
      expect(phone.memo).toBe('');
    });

    it('그 달에 없는 날이면 말일로 당긴다', async () => {
      clinic = await createPlan(tokenA, {
        category: 'MEDICAL',
        totalAmount: 90_000,
        totalMonths: 3,
        startDate: '2027-01-31',
      });

      expect((await rowsOf(clinic.id)).map((row) => row.date)).toEqual([
        '2027-01-31',
        '2027-02-28',
        '2027-03-31',
      ]);
      expect(clinic.endDate).toBe('2027-03-31');
    });

    it('총액 < 개월 수면 400이고 아무것도 만들지 않는다', async () => {
      const before = await prisma.installmentPlan.count({ where: { user: { email: emails[0] } } });
      const res = await http()
        .post('/api/installments')
        .set(auth(tokenA))
        .send(
          withCategoryId(tokenA, {
            category: 'FOOD',
            totalAmount: 2,
            totalMonths: 3,
            startDate: '2026-12-01',
          }),
        )
        .expect(400);
      expect((res.body as ErrorBody).message).toBe(INSTALLMENT_MESSAGES.totalAmountBelowMonths);
      expect(await prisma.installmentPlan.count({ where: { user: { email: emails[0] } } })).toBe(
        before,
      );
    });

    it.each([
      ['수입 카테고리', { category: 'SALARY' }, INSTALLMENT_MESSAGES.category],
      ['개월 수 1', { totalMonths: 1 }, INSTALLMENT_MESSAGES.totalMonths],
      ['개월 수 37', { totalMonths: 37 }, INSTALLMENT_MESSAGES.totalMonths],
      ['개월 수 소수', { totalMonths: 2.5 }, INSTALLMENT_MESSAGES.totalMonths],
      ['총액 0', { totalAmount: 0 }, INSTALLMENT_MESSAGES.totalAmountMin],
      ['총액 10억 초과', { totalAmount: 1_000_000_001 }, INSTALLMENT_MESSAGES.totalAmountMax],
      ['없는 날짜', { startDate: '2026-02-30' }, INSTALLMENT_MESSAGES.startDate],
      ['메모 201자', { memo: 'a'.repeat(201) }, MESSAGES.memoMax],
    ])('%s면 400', async (_, override, message) => {
      const res = await http()
        .post('/api/installments')
        .set(auth(tokenA))
        .send(
          withCategoryId(tokenA, {
            category: 'FOOD',
            totalAmount: 30_000,
            totalMonths: 3,
            startDate: '2026-12-01',
            ...override,
          }),
        )
        .expect(400);
      expect((res.body as ErrorBody).message).toContain(message);
    });

    it('토큰이 없으면 401', async () => {
      await http().get('/api/installments').expect(401);
      await http().post('/api/installments').send({}).expect(401);
    });
  });

  describe('거래 내역과 요약에 항상 들어간다', () => {
    beforeAll(async () => {
      // 반복 지출 규칙(매달 5일 10,000원). includeRecurringExpense=false면 이것만 빠져야 합니다.
      await http()
        .post('/api/recurring')
        .set(auth(tokenA))
        .send(
          withCategoryId(tokenA, {
            type: 'expense',
            category: 'SUBSCRIPTION',
            amount: 10_000,
            dayOfMonth: 5,
            startMonth: '2026-12',
          }),
        )
        .expect(201)
        .expect(legacyResponse);
    });

    it('GET /api/transactions에 할부 필드가 들어간다', async () => {
      const rows = await listTransactions(tokenA, { month: '2026-12', today: TODAY });
      const laptopRow = rows.find((row) => row.installmentPlanId === laptop.id);
      expect(laptopRow).toMatchObject({
        type: 'expense',
        date: '2026-12-10',
        category: 'SHOPPING',
        amount: 100_000,
        memo: '노트북',
        isRecurring: false,
        installmentIndex: 1,
        installmentEndIndex: null,
        installmentTotalMonths: 12,
        isPrepaid: false,
      });

      const recurring = rows.find((row) => row.isRecurring);
      expect(recurring).toMatchObject({
        installmentPlanId: null,
        installmentIndex: null,
        installmentEndIndex: null,
        installmentTotalMonths: null,
        isPrepaid: false,
      });
    });

    it('includeRecurringExpense=false여도 할부 회차는 목록에 남는다', async () => {
      const rows = await listTransactions(tokenA, {
        month: '2026-12',
        today: TODAY,
        includeRecurringExpense: 'false',
      });
      expect(rows.filter((row) => row.installmentPlanId !== null)).toHaveLength(2);
      expect(rows.some((row) => row.isRecurring)).toBe(false);
    });

    it('GET /api/summary/monthly: includeRecurringExpense=false여도 할부 회차는 지출에 들어간다', async () => {
      // 2026-12: 노트북 1회차 100,000 + 휴대폰 2회차 33,333 (+ 반복 지출 10,000)
      const all = await http()
        .get('/api/summary/monthly')
        .query({ month: '2026-12', today: TODAY })
        .set(auth(tokenA))
        .expect(200)
        .expect(legacyResponse);
      expect((all.body as { expenseTotal: number }).expenseTotal).toBe(143_333);

      const res = await http()
        .get('/api/summary/monthly')
        .query({ month: '2026-12', today: TODAY, includeRecurringExpense: 'false' })
        .set(auth(tokenA))
        .expect(200)
        .expect(legacyResponse);
      const body = res.body as {
        expenseTotal: number;
        byCategory: { type: string; category: string; total: number }[];
      };
      expect(body.expenseTotal).toBe(133_333);
      expect(body.byCategory).toEqual(
        expect.arrayContaining([
          { type: 'expense', category: 'SHOPPING', total: 100_000 },
          { type: 'expense', category: 'FOOD', total: 33_333 },
        ]),
      );
    });

    it('GET /api/summary/trend: includeRecurringExpense=false여도 할부 회차는 지출에 들어간다', async () => {
      const res = await http()
        .get('/api/summary/trend')
        .query({ month: '2027-01', months: '2', today: TODAY, includeRecurringExpense: 'false' })
        .set(auth(tokenA))
        .expect(200)
        .expect(legacyResponse);
      const body = res.body as { items: { month: string; expenseTotal: number }[] };
      // 2027-01: 노트북 100,000 + 휴대폰 33,333 + 병원 30,000
      expect(body.items.map((item) => [item.month, item.expenseTotal])).toEqual([
        ['2026-12', 133_333],
        ['2027-01', 163_333],
      ]);
    });
  });

  describe('목록', () => {
    it('summary, timeline, active 순서를 계산한다', async () => {
      const body = await listPlans(tokenA);

      expect(body.today).toBe(TODAY);
      expect(body.summary).toEqual({
        activeCount: 3,
        completedCount: 0,
        thisMonthTotal: 133_333,
        // 노트북 11회 1,100,000 + 휴대폰 2회 66,666 + 병원 3회 90,000
        totalRemainingAmount: 1_256_666,
      });
      expect(body.timeline).toEqual([
        { month: '2026-12', amount: 133_333 },
        { month: '2027-01', amount: 163_333 },
        { month: '2027-02', amount: 130_000 },
        { month: '2027-03', amount: 130_000 },
        { month: '2027-04', amount: 100_000 },
        { month: '2027-05', amount: 100_000 },
      ]);
      // 다음 결제일 오름차순: 휴대폰(12-20), 노트북(01-10), 병원(01-31)
      expect(body.active.map((plan) => plan.id)).toEqual([phone.id, laptop.id, clinic.id]);

      const laptopPlan = body.active[1];
      expect(laptopPlan).toMatchObject({
        status: 'active',
        paidCount: 1,
        paidAmount: 100_000,
        remainingCount: 11,
        remainingAmount: 1_100_000,
        endDate: '2027-11-10',
        nextPayment: { index: 2, date: '2027-01-10', amount: 100_000 },
      });
      expect(laptopPlan.unpaidInstallments.map((p) => p.index)).toEqual([
        2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
      ]);
    });

    it('날짜가 모두 지난 계획은 matured로 completed에 들어간다', async () => {
      const old = await createPlan(tokenA, {
        category: 'TRANSPORT',
        totalAmount: 20_000,
        totalMonths: 2,
        startDate: '2026-01-01',
      });
      const body = await listPlans(tokenA);
      expect(body.completed.map((plan) => plan.id)).toEqual([old.id]);
      expect(body.completed[0]).toMatchObject({
        status: 'matured',
        settledAt: null,
        paidCount: 2,
        remainingCount: 0,
        remainingAmount: 0,
        nextPayment: null,
        unpaidInstallments: [],
        endDate: '2026-02-01',
      });
      expect(body.summary.completedCount).toBe(1);
    });

    it('today 형식이 틀리면 400', async () => {
      await http()
        .get('/api/installments')
        .query({ today: '2026-13-01' })
        .set(auth(tokenA))
        .expect(400);
    });
  });

  describe('선결제', () => {
    it('1회차분: 다음 회차의 날짜를 오늘로 바꾸고 isPrepaid: true', async () => {
      const res = await prepay(tokenA, laptop.id, { count: 1, today: TODAY })
        .expect(200)
        .expect(legacyResponse);
      const body = res.body as PrepayBody;

      expect(body.transaction).toMatchObject({
        date: TODAY,
        amount: 100_000,
        installmentPlanId: laptop.id,
        installmentIndex: 2,
        installmentEndIndex: null,
        installmentTotalMonths: 12,
        isPrepaid: true,
      });
      expect(body.plan).toMatchObject({
        status: 'active',
        paidCount: 2,
        remainingCount: 10,
        remainingAmount: 1_000_000,
        nextPayment: { index: 3, date: '2027-02-10' },
      });
      expect((await rowsOf(laptop.id))[1]).toEqual({
        index: 2,
        endIndex: null,
        date: TODAY,
        amount: 100_000,
        isPrepaid: true,
      });
    });

    it('여러 회차 일부: 첫 내역에 합치고 나머지 내역은 지운다', async () => {
      const res = await prepay(tokenA, laptop.id, {
        count: 3,
        date: '2026-12-16',
        today: TODAY,
      })
        .expect(200)
        .expect(legacyResponse);
      const body = res.body as PrepayBody;

      expect(body.transaction).toMatchObject({
        date: '2026-12-16',
        amount: 300_000,
        installmentIndex: 3,
        installmentEndIndex: 5,
        isPrepaid: true,
      });
      expect(body.plan).toMatchObject({
        status: 'active',
        paidCount: 5,
        remainingCount: 7,
        remainingAmount: 700_000,
        nextPayment: { index: 6, date: '2027-05-10' },
      });

      const rows = await rowsOf(laptop.id);
      expect(rows).toHaveLength(10);
      expect(rows.map((row) => row.index)).toEqual([1, 2, 3, 6, 7, 8, 9, 10, 11, 12]);
      expect(rows.reduce((sum, row) => sum + row.amount, 0)).toBe(1_200_000);

      // 선결제 내역은 거래 내역에도 그 날짜로 보입니다.
      const december = await listTransactions(tokenA, { month: '2026-12', today: TODAY });
      expect(december.find((row) => row.id === body.transaction.id)).toMatchObject({
        installmentIndex: 3,
        installmentEndIndex: 5,
        installmentTotalMonths: 12,
        isPrepaid: true,
      });
    });

    it('남은 회차보다 많이 내려 하면 400이고 바뀌지 않는다', async () => {
      const res = await prepay(tokenA, laptop.id, { count: 8, today: TODAY }).expect(400);
      expect((res.body as ErrorBody).message).toBe(INSTALLMENT_MESSAGES.countExceedsRemaining);
      expect(await rowsOf(laptop.id)).toHaveLength(10);
    });

    it.each([
      ['count 0', { count: 0 }],
      ['count 소수', { count: 1.5 }],
      ['날짜 형식', { count: 1, date: '2026/12/15' }],
    ])('%s면 400', async (_, body) => {
      await prepay(tokenA, laptop.id, body).expect(400);
    });

    it('남은 회차를 모두 내면 settled가 되고 completed로 옮겨진다', async () => {
      const res = await prepay(tokenA, laptop.id, { count: 7, today: TODAY })
        .expect(200)
        .expect(legacyResponse);
      const body = res.body as PrepayBody;

      expect(body.transaction).toMatchObject({
        date: TODAY,
        amount: 700_000,
        installmentIndex: 6,
        installmentEndIndex: 12,
      });
      expect(body.plan).toMatchObject({
        status: 'settled',
        paidCount: 12,
        paidAmount: 1_200_000,
        remainingCount: 0,
        remainingAmount: 0,
        nextPayment: null,
        unpaidInstallments: [],
        // 앞서 3 ~ 5회차를 12-16에 선결제했으므로 그 날짜가 가장 늦습니다.
        endDate: '2026-12-16',
      });
      expect(body.plan.settledAt).not.toBeNull();

      const list = await listPlans(tokenA);
      expect(list.active.map((plan) => plan.id)).not.toContain(laptop.id);
      expect(list.completed.find((plan) => plan.id === laptop.id)?.status).toBe('settled');
      // 이번 달에 모두 냈으므로 이번 달 합계에 들어갑니다.
      expect(list.summary.thisMonthTotal).toBe(1_200_000 + 33_333);
    });

    it('남은 회차가 없으면 400', async () => {
      const res = await prepay(tokenA, laptop.id, { count: 1, today: TODAY }).expect(400);
      expect((res.body as ErrorBody).message).toBe(INSTALLMENT_MESSAGES.nothingToPrepay);
    });

    it('없는 계획이면 404, id가 UUID가 아니면 400', async () => {
      await prepay(tokenA, randomUUID(), { count: 1, today: TODAY }).expect(404);
      await prepay(tokenA, 'not-a-uuid', { count: 1, today: TODAY }).expect(400);
    });
  });

  describe('회차 내역 한 건 수정/삭제', () => {
    async function clinicRow(index: number): Promise<TransactionBody> {
      const rows = await listTransactions(tokenA, {
        from: '2027-01-01',
        to: '2027-03-31',
        today: TODAY,
      });
      const row = rows.find(
        (item) => item.installmentPlanId === clinic.id && item.installmentIndex === index,
      );
      if (!row) throw new Error(`병원 ${index}회차 내역이 없습니다`);
      return row;
    }

    it('금액, 날짜, 카테고리, 메모는 고칠 수 있다', async () => {
      const row = await clinicRow(2);
      const res = await http()
        .patch(`/api/transactions/${row.id}`)
        .set(auth(tokenA))
        .send(
          withCategoryId(tokenA, {
            amount: 31_000,
            date: '2027-02-27',
            category: 'SHOPPING',
            memo: '치과',
          }),
        )
        .expect(200)
        .expect(legacyResponse);
      expect(res.body).toMatchObject({
        amount: 31_000,
        date: '2027-02-27',
        category: 'SHOPPING',
        memo: '치과',
        installmentPlanId: clinic.id,
        installmentIndex: 2,
        installmentTotalMonths: 3,
        isPrepaid: false,
      });
    });

    it('수입으로 바꾸면 400이고 바뀌지 않는다', async () => {
      const row = await clinicRow(1);
      const res = await http()
        .patch(`/api/transactions/${row.id}`)
        .set(auth(tokenA))
        .send(withCategoryId(tokenA, { type: 'income', category: 'REFUND' }))
        .expect(400);
      expect((res.body as ErrorBody).message).toBe(MESSAGES.installmentType);
      expect((await clinicRow(1)).type).toBe('expense');
    });

    it('한 건을 지우면 그 회차만 빠진다', async () => {
      const row = await clinicRow(3);
      await http().delete(`/api/transactions/${row.id}`).set(auth(tokenA)).expect(204);

      expect((await rowsOf(clinic.id)).map((item) => item.index)).toEqual([1, 2]);
      expect(await findPlan(clinic.id)).toMatchObject({
        status: 'active',
        remainingCount: 2,
        remainingAmount: 61_000,
        endDate: '2027-02-27',
      });
    });
  });

  describe('다른 사용자', () => {
    it('목록에 보이지 않고, 선결제/삭제/회차 수정은 404다', async () => {
      const body = await listPlans(tokenB);
      expect(body.active).toEqual([]);
      expect(body.completed).toEqual([]);
      expect(body.summary).toEqual({
        activeCount: 0,
        completedCount: 0,
        thisMonthTotal: 0,
        totalRemainingAmount: 0,
      });

      await prepay(tokenB, clinic.id, { count: 1, today: TODAY }).expect(404);
      await http().delete(`/api/installments/${clinic.id}`).set(auth(tokenB)).expect(404);

      const [row] = await prisma.transaction.findMany({ where: { installmentPlanId: clinic.id } });
      await http()
        .patch(`/api/transactions/${row.id}`)
        .set(auth(tokenB))
        .send(withCategoryId(tokenB, { amount: 1 }))
        .expect(404);
      await http().delete(`/api/transactions/${row.id}`).set(auth(tokenB)).expect(404);

      expect(await listTransactions(tokenB, { month: '2027-01', today: TODAY })).toEqual([]);
      expect(await rowsOf(clinic.id)).toHaveLength(2);
    });
  });

  describe('계획 삭제', () => {
    it('계획과 모든 회차 내역(낸 회차 포함)을 지운다', async () => {
      expect(await rowsOf(phone.id)).toHaveLength(3);

      await http().delete(`/api/installments/${phone.id}`).set(auth(tokenA)).expect(204);

      expect(await rowsOf(phone.id)).toEqual([]);
      expect(await prisma.installmentPlan.findUnique({ where: { id: phone.id } })).toBeNull();
      expect(await findPlan(phone.id)).toBeUndefined();

      const res = await http()
        .delete(`/api/installments/${phone.id}`)
        .set(auth(tokenA))
        .expect(404);
      expect((res.body as ErrorBody).message).toBe(INSTALLMENT_MESSAGES.notFound);
    });
  });
});
