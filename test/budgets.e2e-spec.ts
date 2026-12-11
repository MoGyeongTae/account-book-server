import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { BUDGET_MESSAGES } from '../src/budgets/budgets.constants';
import { resolveBudgetPeriod } from '../src/common/date-only';
import { PrismaService } from '../src/prisma/prisma.service';

interface BudgetBody {
  month: string;
  amount: number | null;
  isInherited: boolean;
  sourceMonth: string | null;
}

interface ErrorBody {
  statusCode: number;
  message: string | string[];
}

const ROOT = join(__dirname, '..');
const PRISMA_CLI = require.resolve('prisma/build/index.js');

/** 저장소의 prisma CLI를 실행합니다. 0이 아닌 종료 코드면 예외를 던집니다. */
function prismaCli(args: string[], env: NodeJS.ProcessEnv = process.env): string {
  return execFileSync(process.execPath, [PRISMA_CLI, ...args], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

/** url의 schema 쿼리 파라미터를 바꿉니다. 빈 스키마에 마이그레이션을 처음부터 적용해 보는 데 씁니다. */
function withSchema(url: string, schema: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set('schema', schema);
  return parsed.toString();
}

/**
 * 실제 DB(DATABASE_URL)에 사용자 둘을 만들고 예산을 넣었다가 지웁니다.
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('월 예산 (e2e)', () => {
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
    return (res.body as { accessToken: string }).accessToken;
  }

  /**
   * GET 응답에는 예산 시작일과 기간도 들어 있습니다. 이 파일의 사용자는 시작일을 바꾸지 않으므로
   * 기본값(1, 그 달 1일 ~ 말일)인지 확인하고 나머지 필드만 돌려줍니다.
   */
  async function getBudget(token: string, month: string): Promise<BudgetBody> {
    const res = await http().get('/api/budgets').query({ month }).set(auth(token)).expect(200);
    const { cycleStartDay, period, ...budget } = res.body as BudgetBody & {
      cycleStartDay: number;
      period: { from: string; to: string };
    };
    expect({ cycleStartDay, period }).toEqual({
      cycleStartDay: 1,
      period: resolveBudgetPeriod(month, 1),
    });
    return budget;
  }

  async function putBudget(token: string, month: string, amount: number | null) {
    const res = await http()
      .put(`/api/budgets/${month}`)
      .set(auth(token))
      .send({ amount })
      .expect(200);
    return res.body as BudgetBody;
  }

  async function deleteBudget(token: string, month: string): Promise<void> {
    await http().delete(`/api/budgets/${month}`).set(auth(token)).expect(204);
  }

  async function expect400(req: request.Test, message: string): Promise<void> {
    const res = await req.expect(400);
    const body = res.body as ErrorBody;
    const messages = Array.isArray(body.message) ? body.message : [body.message];
    expect(messages).toContain(message);
  }

  const inherited = (month: string, amount: number, sourceMonth: string): BudgetBody => ({
    month,
    amount,
    isInherited: true,
    sourceMonth,
  });
  const own = (month: string, amount: number): BudgetBody => ({
    month,
    amount,
    isInherited: false,
    sourceMonth: month,
  });
  const none = (month: string): BudgetBody => ({
    month,
    amount: null,
    isInherited: false,
    sourceMonth: null,
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    [tokenA, tokenB] = await Promise.all(emails.map(signup));
  });

  afterAll(async () => {
    // 예산은 onDelete: Cascade로 사용자와 함께 지워집니다.
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
    await app.close();
  });

  describe('마이그레이션', () => {
    it('monthly_budgets 마이그레이션이 적용되어 있고 RLS가 켜져 있다', async () => {
      const rows = await prisma.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM _prisma_migrations
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`;
      expect(rows.map((row) => row.migration_name)).toEqual(
        expect.arrayContaining([expect.stringMatching(/_monthly_budgets$/)]),
      );

      const [row] = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
        SELECT relrowsecurity FROM pg_class WHERE oid = 'public.monthly_budgets'::regclass`;
      expect(row.relrowsecurity).toBe(true);
    });

    it.each([0, 1_000_000_001])('DB도 금액 %p를 막는다 (CHECK 제약)', async (amount) => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: emails[0] } });
      await expect(
        prisma.monthlyBudget.create({ data: { userId: user.id, month: '1999-01', amount } }),
      ).rejects.toThrow();
    });

    it('DB에 null(해제)은 저장된다', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { email: emails[0] } });
      const row = await prisma.monthlyBudget.create({
        data: { userId: user.id, month: '1999-02', amount: null },
      });
      expect(row.amount).toBeNull();
      await prisma.monthlyBudget.delete({ where: { id: row.id } });
    });

    it('빈 스키마에 migrate deploy가 처음부터 적용되고, 스키마와 차이(drift)가 없다', async () => {
      const base = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
      if (!base) throw new Error('DIRECT_URL 또는 DATABASE_URL이 필요합니다.');
      const schema = `e2e_migrate_${randomUUID().replace(/-/g, '')}`;
      const url = withSchema(base, schema);
      const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };

      try {
        prismaCli(['migrate', 'deploy'], env);
        // --exit-code: 차이가 없으면 0, 있으면 2로 끝나 예외가 납니다.
        const diff = prismaCli(
          [
            'migrate',
            'diff',
            '--from-url',
            url,
            '--to-schema-datamodel',
            'prisma/schema.prisma',
            '--exit-code',
          ],
          env,
        );
        expect(diff).toContain('No difference detected');
      } finally {
        const admin = new PrismaClient({ datasourceUrl: base });
        try {
          await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        } finally {
          await admin.$disconnect();
        }
      }
    }, 180_000);
  });

  describe('인증', () => {
    it.each([
      ['get', '/api/budgets?month=2026-01'],
      ['put', '/api/budgets/2026-01'],
      ['delete', '/api/budgets/2026-01'],
    ] as const)('%s %s는 토큰이 없으면 401', async (method, path) => {
      await http()[method](path).expect(401);
    });
  });

  describe('설정과 이월', () => {
    it('기록이 없으면 예산 없음', async () => {
      await expect(getBudget(tokenA, '2030-01')).resolves.toEqual(none('2030-01'));
    });

    it('새 예산을 정하면 200과 그 달 값을 돌려준다', async () => {
      await expect(putBudget(tokenA, '2030-03', 500000)).resolves.toEqual(own('2030-03', 500000));
      await expect(getBudget(tokenA, '2030-03')).resolves.toEqual(own('2030-03', 500000));
    });

    it('이전 달은 영향을 받지 않는다', async () => {
      await expect(getBudget(tokenA, '2030-02')).resolves.toEqual(none('2030-02'));
    });

    it('다음 달부터 자동으로 이어받는다 (해가 바뀌어도)', async () => {
      await expect(getBudget(tokenA, '2030-04')).resolves.toEqual(
        inherited('2030-04', 500000, '2030-03'),
      );
      await expect(getBudget(tokenA, '2031-02')).resolves.toEqual(
        inherited('2031-02', 500000, '2030-03'),
      );
    });

    it('특정 달을 따로 정하면 그 달부터 새 값을 이어받는다', async () => {
      await expect(putBudget(tokenA, '2030-06', 700000)).resolves.toEqual(own('2030-06', 700000));

      await expect(getBudget(tokenA, '2030-05')).resolves.toEqual(
        inherited('2030-05', 500000, '2030-03'),
      );
      await expect(getBudget(tokenA, '2030-06')).resolves.toEqual(own('2030-06', 700000));
      await expect(getBudget(tokenA, '2030-08')).resolves.toEqual(
        inherited('2030-08', 700000, '2030-06'),
      );
    });

    it('같은 달을 다시 PUT하면 값을 바꾼다 (upsert)', async () => {
      await expect(putBudget(tokenA, '2030-06', 800000)).resolves.toEqual(own('2030-06', 800000));
      await expect(getBudget(tokenA, '2030-07')).resolves.toEqual(
        inherited('2030-07', 800000, '2030-06'),
      );
      const user = await prisma.user.findUniqueOrThrow({ where: { email: emails[0] } });
      await expect(
        prisma.monthlyBudget.count({ where: { userId: user.id, month: '2030-06' } }),
      ).resolves.toBe(1);
    });

    it('DELETE하면 그 달은 다시 이전 예산을 이어받는다', async () => {
      await deleteBudget(tokenA, '2030-06');

      await expect(getBudget(tokenA, '2030-06')).resolves.toEqual(
        inherited('2030-06', 500000, '2030-03'),
      );
      await expect(getBudget(tokenA, '2030-08')).resolves.toEqual(
        inherited('2030-08', 500000, '2030-03'),
      );
    });

    it('DELETE는 기록이 없어도 204다 (멱등)', async () => {
      await deleteBudget(tokenA, '2030-06');
      await deleteBudget(tokenA, '2045-01');
    });

    it('amount: null로 해제하면 그 달과 이후 달 모두 예산이 없다', async () => {
      await expect(putBudget(tokenA, '2030-09', null)).resolves.toEqual(none('2030-09'));

      await expect(getBudget(tokenA, '2030-08')).resolves.toEqual(
        inherited('2030-08', 500000, '2030-03'),
      );
      await expect(getBudget(tokenA, '2030-09')).resolves.toEqual(none('2030-09'));
      await expect(getBudget(tokenA, '2030-12')).resolves.toEqual(none('2030-12'));
      await expect(getBudget(tokenA, '2032-01')).resolves.toEqual(none('2032-01'));
    });

    it('해제 뒤 다시 정하면 그 달부터 이어받는다', async () => {
      await putBudget(tokenA, '2031-01', 300000);

      await expect(getBudget(tokenA, '2030-12')).resolves.toEqual(none('2030-12'));
      await expect(getBudget(tokenA, '2031-04')).resolves.toEqual(
        inherited('2031-04', 300000, '2031-01'),
      );
    });

    it('해제 기록을 DELETE하면 다시 이전 예산을 이어받는다', async () => {
      await deleteBudget(tokenA, '2030-09');

      await expect(getBudget(tokenA, '2030-11')).resolves.toEqual(
        inherited('2030-11', 500000, '2030-03'),
      );
    });
  });

  describe('사용자 분리', () => {
    it('다른 사용자의 예산은 보이지도, 이어받지도 않는다', async () => {
      await expect(getBudget(tokenB, '2030-03')).resolves.toEqual(none('2030-03'));
      await expect(getBudget(tokenB, '2030-11')).resolves.toEqual(none('2030-11'));
    });

    it('같은 달을 각자 정해도 서로 덮어쓰지 않는다', async () => {
      await putBudget(tokenB, '2030-03', 100000);

      await expect(getBudget(tokenA, '2030-03')).resolves.toEqual(own('2030-03', 500000));
      await expect(getBudget(tokenB, '2030-05')).resolves.toEqual(
        inherited('2030-05', 100000, '2030-03'),
      );
    });

    it('DELETE는 내 기록만 지운다', async () => {
      await deleteBudget(tokenB, '2030-03');

      await expect(getBudget(tokenA, '2030-03')).resolves.toEqual(own('2030-03', 500000));
      await expect(getBudget(tokenB, '2030-03')).resolves.toEqual(none('2030-03'));
    });
  });

  describe('검증', () => {
    it.each([1, 1_000_000_000])('amount %p는 경계값이라 받는다', async (amount) => {
      await expect(putBudget(tokenB, '2040-01', amount)).resolves.toEqual(own('2040-01', amount));
    });

    it.each([
      [0, BUDGET_MESSAGES.amountMin],
      [-1000, BUDGET_MESSAGES.amountMin],
      [1_000_000_001, BUDGET_MESSAGES.amountMax],
      [1000.5, BUDGET_MESSAGES.amountInt],
      ['1000', BUDGET_MESSAGES.amountInt],
      [true, BUDGET_MESSAGES.amountInt],
    ])('amount %p는 400이고 저장하지 않는다', async (amount, message) => {
      await expect400(
        http().put('/api/budgets/2040-02').set(auth(tokenB)).send({ amount }),
        message,
      );
      await expect(getBudget(tokenB, '2040-02')).resolves.toEqual(
        inherited('2040-02', 1_000_000_000, '2040-01'),
      );
    });

    it('amount를 빼면 400', async () => {
      await expect400(
        http().put('/api/budgets/2040-02').set(auth(tokenB)).send({}),
        BUDGET_MESSAGES.amountInt,
      );
    });

    it('DTO에 없는 필드는 400', async () => {
      await http()
        .put('/api/budgets/2040-02')
        .set(auth(tokenB))
        .send({ amount: 1000, month: '2040-03' })
        .expect(400);
    });

    const badMonths = ['2026-13', '2026-00', '2026-1', '202601', '2026-01-01', 'abcd'];

    it.each(badMonths)('GET month=%p는 400', async (month) => {
      await expect400(
        http().get('/api/budgets').query({ month }).set(auth(tokenA)),
        BUDGET_MESSAGES.month,
      );
    });

    it('GET에 month가 없으면 400', async () => {
      await expect400(http().get('/api/budgets').set(auth(tokenA)), BUDGET_MESSAGES.month);
    });

    it.each(badMonths)('PUT /api/budgets/%s는 400', async (month) => {
      await expect400(
        http().put(`/api/budgets/${month}`).set(auth(tokenA)).send({ amount: 1000 }),
        BUDGET_MESSAGES.month,
      );
    });

    it.each(badMonths)('DELETE /api/budgets/%s는 400', async (month) => {
      await expect400(
        http().delete(`/api/budgets/${month}`).set(auth(tokenA)),
        BUDGET_MESSAGES.month,
      );
    });
  });
});
