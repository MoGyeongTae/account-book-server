import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { SearchTransactionsResponseDto } from '../src/transactions/dto/search-transactions-response.dto';
import { TransactionResponseDto } from '../src/transactions/dto/transaction-response.dto';
import { MESSAGES, SEARCH_KINDS, SEARCH_SORTS } from '../src/transactions/transactions.constants';
import { categoryIdOf, registerCategories, withCategoryId } from './helpers/categories';

type Query = Record<string, string | string[]>;

/**
 * 거래 내역 검색(GET /api/transactions/search).
 * 실제 DB(DATABASE_URL)에 사용자 둘을 만들고 내역, 반복 규칙, 할부를 넣었다가 지웁니다.
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('거래 내역 검색 (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const emails = [0, 1].map(() => `e2e-${randomUUID()}@example.com`);
  let tokenA: string;
  let tokenB: string;
  let ruleId: string;

  const PATH = '/api/transactions/search';
  const RANGE = { from: '2026-01-01', to: '2026-03-31' };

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

  async function post(token: string, path: string, body: object): Promise<{ id: string }> {
    const res = await http()
      .post(path)
      .set(auth(token))
      .send(withCategoryId(token, body))
      .expect(201);
    return res.body as { id: string };
  }

  async function search(query: Query = {}, token = tokenA): Promise<SearchTransactionsResponseDto> {
    const res = await http()
      .get(PATH)
      .query({ ...RANGE, ...query })
      .set(auth(token))
      .expect(200);
    return res.body as SearchTransactionsResponseDto;
  }

  async function list(query: Query = RANGE): Promise<TransactionResponseDto[]> {
    const res = await http().get('/api/transactions').query(query).set(auth(tokenA)).expect(200);
    return res.body as TransactionResponseDto[];
  }

  const memos = (body: SearchTransactionsResponseDto) => body.items.map((item) => item.memo).sort();
  const byId = (items: TransactionResponseDto[]) =>
    [...items].sort((a, b) => (a.id < b.id ? -1 : 1));

  function summaryOf(items: TransactionResponseDto[]) {
    const expenses = items.filter((item) => item.type === 'expense');
    const incomes = items.filter((item) => item.type === 'income');
    const sum = (rows: TransactionResponseDto[]) => rows.reduce((t, row) => t + row.amount, 0);
    return {
      expense: sum(expenses),
      income: sum(incomes),
      balance: sum(incomes) - sum(expenses),
      expenseCount: expenses.length,
      incomeCount: incomes.length,
    };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    tokenA = await signup(emails[0]);
    tokenB = await signup(emails[1]);

    const single = (
      date: string,
      category: string,
      amount: number,
      memo: string,
      type = 'expense',
    ) => post(tokenA, '/api/transactions', { type, date, category, amount, memo });

    // 같은 날짜, 같은 금액이 많아 tie-breaker가 없으면 페이지 순서가 흔들리는 데이터
    await single('2026-01-10', 'FOOD', 5_000, 'Starbucks 강남');
    await single('2026-01-10', 'FOOD', 5_000, 'STARBUCKS 역삼');
    await single('2026-01-10', 'TRANSPORT', 5_000, '버스');
    await single('2026-02-10', 'TRANSPORT', 5_000, '지하철');
    await single('2026-01-11', 'SHOPPING', 7_000, '100% 할인');
    await single('2026-01-11', 'SHOPPING', 7_000, '1000원 할인');
    await single('2026-01-12', 'SHOPPING', 7_000, 'a_b');
    await single('2026-01-12', 'SHOPPING', 7_000, 'axb');
    await single('2026-01-13', 'SHOPPING', 7_000, 'c:\\temp');
    await single('2026-01-14', 'FOOD', 3_000, '');
    await single('2026-03-31', 'SALARY', 100_000, '보너스', 'income');
    await single('2026-04-01', 'FOOD', 1, '범위 밖 starbucks');

    // 예정 항목 3건(1~3월) 중 2월은 수정해서 저장, 또 다른 규칙은 2월을 건너뜀
    const rule = { startMonth: '2026-01', endMonth: '2026-03' };
    const subscription = await post(tokenA, '/api/recurring', {
      ...rule,
      type: 'expense',
      category: 'SUBSCRIPTION',
      amount: 5_000,
      memo: 'Starbucks_구독 50%',
      dayOfMonth: 10,
    });
    ruleId = subscription.id;
    await http()
      .put(`/api/recurring/${ruleId}/occurrences/2026-02`)
      .set(auth(tokenA))
      .send({ amount: 6_000 })
      .expect(200);
    // 저장한 발생분은 규칙을 지우면 일반 내역(isRecurring: false)이 됩니다.
    const removed = await post(tokenA, '/api/recurring', {
      ...rule,
      type: 'expense',
      category: 'MEDICAL',
      amount: 400,
      memo: '규칙 삭제됨',
      dayOfMonth: 15,
    });
    await http()
      .put(`/api/recurring/${removed.id}/occurrences/2026-01`)
      .set(auth(tokenA))
      .send({ amount: 500 })
      .expect(200);
    await http().delete(`/api/recurring/${removed.id}`).set(auth(tokenA)).expect(204);
    const salary = await post(tokenA, '/api/recurring', {
      ...rule,
      type: 'income',
      category: 'SALARY',
      amount: 3_000_000,
      memo: '월급',
      dayOfMonth: 31,
    });
    await http()
      .delete(`/api/recurring/${salary.id}/occurrences/2026-02`)
      .set(auth(tokenA))
      .expect(204);

    await post(tokenA, '/api/installments', {
      category: 'SHOPPING',
      totalAmount: 300_000,
      totalMonths: 4,
      startDate: '2026-01-20',
      memo: '노트북 할부',
    });

    await post(tokenB, '/api/transactions', {
      type: 'expense',
      date: '2026-01-10',
      category: 'FOOD',
      amount: 999,
      memo: 'B의 starbucks',
    });
    await post(tokenB, '/api/recurring', {
      ...rule,
      type: 'expense',
      category: 'FOOD',
      amount: 888,
      memo: 'B의 starbucks 정기',
      dayOfMonth: 1,
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  describe('기존 목록·요약과 일치', () => {
    it('조건이 없으면 같은 기간 목록과 같은 항목(모든 필드)을 준다', async () => {
      const rows = await list();
      const body = await search({ limit: '100' });
      // 일반 11 + 규칙이 지워진 발생분 1 + 수정한 발생분 1 + 예정(구독 2, 월급 2) + 할부 3
      expect(rows).toHaveLength(20);
      expect(byId(body.items)).toEqual(byId(rows));
      expect(body).toMatchObject({ page: 1, limit: 100, totalCount: 20, hasMore: false });
      expect(body.summary).toEqual(summaryOf(rows));
    });

    it('한 달 범위의 summary는 월별 요약과 같다', async () => {
      for (const [month, to] of [
        ['2026-01', '2026-01-31'],
        ['2026-02', '2026-02-28'],
        ['2026-03', '2026-03-31'],
      ]) {
        const res = await http()
          .get('/api/summary/monthly')
          .query({ month })
          .set(auth(tokenA))
          .expect(200);
        const monthly = res.body as { incomeTotal: number; expenseTotal: number; balance: number };
        const { summary } = await search({ from: `${month}-01`, to, limit: '1' });
        expect(summary).toMatchObject({
          income: monthly.incomeTotal,
          expense: monthly.expenseTotal,
          balance: monthly.balance,
        });
      }
    });

    it('미래의 예정 항목은 isUpcoming: true로 준다', async () => {
      const year = new Date().getUTCFullYear() + 2;
      const future = await post(tokenB, '/api/recurring', {
        type: 'expense',
        category: 'FOOD',
        amount: 10,
        memo: 'future',
        dayOfMonth: 5,
        startMonth: `${year}-01`,
        endMonth: `${year}-01`,
      });
      const body = await search({ from: `${year}-01-01`, to: `${year}-01-31` }, tokenB);
      expect(body.items).toEqual([
        expect.objectContaining({ id: `recurring:${future.id}:${year}-01`, isUpcoming: true }),
      ]);
    });
  });

  describe('q', () => {
    it('대소문자를 무시하고 저장된 내역과 예정 항목에서 함께 찾는다', async () => {
      const expected = [
        'STARBUCKS 역삼',
        'Starbucks 강남',
        'Starbucks_구독 50%',
        'Starbucks_구독 50%',
        'Starbucks_구독 50%',
      ].sort();
      for (const q of ['starbucks', 'STARBUCKS', '  StarBucks ']) {
        expect(memos(await search({ q }))).toEqual(expected);
      }
    });

    it('%, _, \\를 글자 그대로 찾는다', async () => {
      const subscription = Array<string>(3).fill('Starbucks_구독 50%');
      expect(memos(await search({ q: '%' }))).toEqual(['100% 할인', ...subscription].sort());
      expect(memos(await search({ q: '0% ' }))).toEqual(['100% 할인', ...subscription].sort());
      expect(memos(await search({ q: '_' }))).toEqual(['a_b', ...subscription].sort());
      expect(memos(await search({ q: 'a_b' }))).toEqual(['a_b']);
      expect(memos(await search({ q: '\\' }))).toEqual(['c:\\temp']);
      expect(memos(await search({ q: '\\%' }))).toEqual([]);
    });

    it('공백만 보내면 조건이 없고, 메모가 빈 내역은 검색어에 걸리지 않는다', async () => {
      const blank = await search({ q: '   ' });
      expect(blank.totalCount).toBe(20);
      expect(blank.items.some((item) => item.memo === '')).toBe(true);
      expect((await search({ q: '없는 메모' })).summary).toEqual(summaryOf([]));
    });
  });

  describe('type, kind', () => {
    it('type으로 저장된 내역과 예정 항목을 함께 거른다', async () => {
      const rows = await list();
      for (const type of ['expense', 'income']) {
        const body = await search({ type });
        expect(byId(body.items)).toEqual(byId(rows.filter((row) => row.type === type)));
        expect(body.totalCount).toBeGreaterThan(0);
      }
    });

    it('single은 정기도 할부도 아닌 내역(규칙이 지워진 발생분 포함)이다', async () => {
      const body = await search({ kind: 'single' });
      expect(body.totalCount).toBe(12);
      expect(body.items.every((item) => !item.isRecurring && item.installmentPlanId === null)).toBe(
        true,
      );
      expect(body.items.map((item) => item.memo)).toContain('규칙 삭제됨');
      expect(body.summary).toEqual(summaryOf(body.items));
    });

    it('recurring은 예정 항목과 수정해서 저장한 발생분을 함께 주고 같은 회차는 한 번만 준다', async () => {
      const body = await search({ kind: 'recurring', sort: 'date_asc' });
      expect(body.items.map((item) => [item.date, item.memo, item.amount])).toEqual([
        ['2026-01-10', 'Starbucks_구독 50%', 5_000],
        ['2026-01-31', '월급', 3_000_000],
        ['2026-02-10', 'Starbucks_구독 50%', 6_000],
        ['2026-03-10', 'Starbucks_구독 50%', 5_000],
        ['2026-03-31', '월급', 3_000_000],
      ]);
      expect(body.items.every((item) => item.isRecurring)).toBe(true);
      const occurrences = body.items.map(
        (item) => `${item.recurringRuleId}:${item.recurringMonth}`,
      );
      expect(new Set(occurrences).size).toBe(5);
      expect(body.items[0]).toMatchObject({
        id: `recurring:${ruleId}:2026-01`,
        isUpcoming: false,
        installmentPlanId: null,
        category: { name: '구독' },
      });
      expect(body.items[2]).toMatchObject({ recurringRuleId: ruleId, recurringMonth: '2026-02' });
      expect(body.items[2].id).not.toContain('recurring:');
      expect(body.totalCount).toBe(5);
      expect(body.summary).toEqual({
        expense: 16_000,
        income: 6_000_000,
        balance: 5_984_000,
        expenseCount: 3,
        incomeCount: 2,
      });
    });

    it('recurring의 페이지를 나눠도 totalCount와 summary는 전체 기준이다', async () => {
      const all = await search({ kind: 'recurring' });
      const first = await search({ kind: 'recurring', limit: '3' });
      const second = await search({ kind: 'recurring', limit: '3', page: '2' });
      expect([...first.items, ...second.items]).toEqual(all.items);
      for (const body of [first, second]) {
        expect(body).toMatchObject({ totalCount: 5, summary: all.summary });
      }
    });

    it('installment은 기간 안의 할부 회차다', async () => {
      const body = await search({ kind: 'installment', sort: 'date_asc' });
      expect(body.items.map((item) => [item.date, item.installmentIndex])).toEqual([
        ['2026-01-20', 1],
        ['2026-02-20', 2],
        ['2026-03-20', 3],
      ]);
      expect(body.items[0].installmentTotalMonths).toBe(4);
      expect(body.summary).toMatchObject({ expense: 225_000, expenseCount: 3 });
    });

    it.each<[string, Query]>([
      ['조건 없음', {}],
      ['q', { q: 'starbucks' }],
      ['type', { type: 'income' }],
      ['수정한 회차만 걸리는 기간', { from: '2026-02-01', to: '2026-02-28' }],
      ['수정한 회차 날짜를 뺀 기간', { from: '2026-02-11', to: '2026-03-09' }],
    ])('세 kind는 겹치지 않고 합치면 미지정 결과와 같다: %s', async (_name, query) => {
      const all = await search(query);
      const parts = await Promise.all(SEARCH_KINDS.map((kind) => search({ ...query, kind })));
      const items = parts.flatMap((part) => part.items);
      expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
      expect(byId(items)).toEqual(byId(all.items));
      expect(parts.reduce((total, part) => total + part.totalCount, 0)).toBe(all.totalCount);
      expect(all.summary).toEqual(summaryOf(items));
      for (const part of parts) expect(part.summary).toEqual(summaryOf(part.items));
    });
  });

  describe('categoryIds', () => {
    it('쉼표와 반복 파라미터가 같은 결과를 주고 예정 항목에도 적용된다', async () => {
      const ids = [categoryIdOf(tokenA, 'TRANSPORT'), categoryIdOf(tokenA, 'SUBSCRIPTION')];
      const expected = byId((await list()).filter((row) => ids.includes(row.categoryId)));
      expect(expected).toHaveLength(5);
      for (const categoryIds of [ids.join(','), ids, ids.join(',').toUpperCase()]) {
        expect(byId((await search({ categoryIds })).items)).toEqual(expected);
      }
    });

    it('20개까지 받고, 남의 카테고리는 일치하는 항목이 없다', async () => {
      const others = Array.from({ length: 19 }, () => randomUUID());
      const foods = await search({ categoryIds: [categoryIdOf(tokenA, 'FOOD'), ...others] });
      expect(foods.totalCount).toBe(3);
      expect((await search({ categoryIds: categoryIdOf(tokenB, 'FOOD') })).totalCount).toBe(0);
    });

    it('다른 조건과 AND로 겹친다', async () => {
      const body = await search({
        q: 'starbucks',
        type: 'expense',
        kind: 'recurring',
        categoryIds: categoryIdOf(tokenA, 'SUBSCRIPTION'),
      });
      expect(body.summary).toEqual({
        expense: 16_000,
        income: 0,
        balance: -16_000,
        expenseCount: 3,
        incomeCount: 0,
      });
    });
  });

  describe('정렬과 페이징', () => {
    const compare = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);

    it.each(SEARCH_SORTS)('%s: 정해진 순서이고 페이지 사이에 중복과 누락이 없다', async (sort) => {
      const direction = sort.endsWith('_desc') ? -1 : 1;
      const expected = (await list()).sort(
        (a, b) =>
          direction *
          ((sort.startsWith('amount') ? compare(a.amount, b.amount) : 0) ||
            compare(a.date, b.date) ||
            compare(a.id, b.id)),
      );

      for (const limit of [1, 4, 20]) {
        const items: TransactionResponseDto[] = [];
        const pages = Math.ceil(expected.length / limit);
        for (let page = 1; page <= pages; page += 1) {
          const body = await search({ sort, page: String(page), limit: String(limit) });
          expect(body).toMatchObject({ page, limit, totalCount: 20, hasMore: page < pages });
          expect(body.summary).toEqual(summaryOf(expected));
          items.push(...body.items);
        }
        expect(items).toEqual(expected);
      }
    });

    it('기본은 date_desc, page 1, limit 50이다', async () => {
      const body = await search();
      expect(body).toMatchObject({ page: 1, limit: 50 });
      expect(body).toEqual(await search({ sort: 'date_desc', page: '1', limit: '50' }));
    });

    it('마지막 페이지를 넘으면 items만 비고 전체 기준 값은 그대로다', async () => {
      const body = await search({ page: '99' });
      expect(body).toMatchObject({ items: [], page: 99, totalCount: 20, hasMore: false });
      expect(body.summary.expenseCount).toBe(17);
    });
  });

  describe('검증과 권한', () => {
    const id = randomUUID();
    const cases: [string, Query, string][] = [
      ['from 없음', { to: '2026-01-31' }, MESSAGES.searchFrom],
      ['to 없음', { from: '2026-01-01' }, MESSAGES.searchTo],
      ['없는 날짜', { ...RANGE, from: '2026-02-30' }, MESSAGES.searchFrom],
      ['날짜 형식', { ...RANGE, to: '20260331' }, MESSAGES.searchTo],
      ['from > to', { from: '2026-02-01', to: '2026-01-31' }, MESSAGES.rangeOrder],
      ['733일', { from: '2024-01-01', to: '2026-01-02' }, MESSAGES.searchRangeTooLong],
      ['q 101자', { ...RANGE, q: 'a'.repeat(101) }, MESSAGES.searchQMax],
      ['q 반복', { ...RANGE, q: ['a', 'b'] }, MESSAGES.searchQString],
      ['type', { ...RANGE, type: 'transfer' }, MESSAGES.type],
      ['kind', { ...RANGE, kind: 'all' }, MESSAGES.searchKind],
      ['sort', { ...RANGE, sort: 'date' }, MESSAGES.searchSort],
      ['categoryIds 형식', { ...RANGE, categoryIds: `${id},abc` }, MESSAGES.searchCategoryIds],
      ['categoryIds 빈 값', { ...RANGE, categoryIds: '' }, MESSAGES.searchCategoryIds],
      [
        'categoryIds 21개',
        { ...RANGE, categoryIds: Array<string>(21).fill(id).join(',') },
        MESSAGES.searchCategoryIdsMax,
      ],
      ...['0', '-1', '1.5', 'abc', ''].map((page): [string, Query, string] => [
        `page=${page}`,
        { ...RANGE, page },
        MESSAGES.searchPage,
      ]),
      ...['0', '101', '1.5', 'abc', ''].map((limit): [string, Query, string] => [
        `limit=${limit}`,
        { ...RANGE, limit },
        MESSAGES.searchLimit,
      ]),
      ['모르는 쿼리', { ...RANGE, foo: '1' }, 'property foo should not exist'],
    ];

    it.each(cases)('%s → 400', async (_name, query, message) => {
      const res = await http().get(PATH).query(query).set(auth(tokenA)).expect(400);
      const body = res.body as { message: string | string[] };
      expect([body.message].flat()).toContain(message);
    });

    it('732일과 q 100자는 받는다', async () => {
      await search({ from: '2024-01-01', to: '2026-01-01', q: 'a'.repeat(100) });
    });

    it('토큰이 없거나 잘못되면 401', async () => {
      await http().get(PATH).query(RANGE).expect(401);
      await http().get(PATH).query(RANGE).set(auth('invalid')).expect(401);
    });

    it('다른 사용자의 내역과 정기 항목은 서로 보이지 않는다', async () => {
      const bodyA = await search({ limit: '100' });
      const bodyB = await search({ limit: '100' }, tokenB);
      expect(bodyA.items.some((item) => item.memo.startsWith('B의'))).toBe(false);
      expect(bodyB.totalCount).toBe(4);
      expect(bodyB.items.every((item) => item.memo.startsWith('B의'))).toBe(true);
      expect(bodyB.summary).toMatchObject({ expense: 999 + 888 * 3, income: 0 });
    });
  });
});
