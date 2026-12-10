import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { REFRESH_COOKIE_NAME } from '../src/auth/auth.constants';
import { PrismaService } from '../src/prisma/prisma.service';

interface AuthBody {
  accessToken: string;
  user: { id: string; email: string };
}

/** Set-Cookie 헤더에서 refresh 쿠키 한 줄을 찾습니다. */
function refreshSetCookie(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const line = raw?.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
  if (!line) {
    throw new Error(`refresh cookie not set: ${JSON.stringify(raw)}`);
  }
  return line;
}

/** 다음 요청의 Cookie 헤더로 쓸 `name=value` */
function cookiePair(setCookie: string): string {
  return setCookie.split(';')[0];
}

/**
 * 실제 DB(DATABASE_URL)에 사용자를 만들고 지웁니다.
 * 운영 DB가 아닌 개발/테스트용 DB URL로 실행하세요.
 */
describe('/api/auth (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const email = `e2e-${randomUUID()}@example.com`;
  const password = 'password123';

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication({ logger: ['error'] });
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    // refresh 토큰은 onDelete: Cascade로 함께 지워집니다.
    await prisma.user.deleteMany({ where: { email } });
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  let userId: string;
  let signupCookie: string;
  let loginCookie: string;
  let accessToken: string;
  let rotatedCookie: string;

  describe('signup', () => {
    it('201과 { accessToken, user }를 주고 httpOnly refresh 쿠키를 심는다', async () => {
      const res = await http()
        .post('/api/auth/signup')
        .send({ email: `  ${email.toUpperCase()} `, password })
        .expect(201);

      const body = res.body as AuthBody;
      expect(body).toEqual({
        accessToken: expect.any(String) as string,
        user: { id: expect.any(String) as string, email },
      });
      userId = body.user.id;

      const setCookie = refreshSetCookie(res);
      expect(setCookie).toMatch(/HttpOnly/i);
      expect(setCookie).toMatch(/SameSite=Lax/i);
      expect(setCookie).toMatch(/Path=\/api\/auth(;|$)/);
      expect(setCookie).toMatch(/Expires=/);
      // NODE_ENV가 production이 아니면 Secure를 붙이지 않습니다(http://localhost 개발용).
      expect(setCookie).not.toMatch(/Secure/i);
      signupCookie = cookiePair(setCookie);

      // DB에는 원문이 아니라 해시만 저장됩니다.
      const raw = decodeURIComponent(signupCookie.split('=')[1]);
      const stored = await prisma.refreshToken.findMany({ where: { userId } });
      expect(stored).toHaveLength(1);
      expect(stored[0].tokenHash).not.toBe(raw);
      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    });

    it('같은 이메일이면 409', async () => {
      const res = await http().post('/api/auth/signup').send({ email, password }).expect(409);

      expect(res.body).toMatchObject({ message: '이미 가입된 이메일입니다.' });
    });

    it('이메일 형식이 틀리거나 비밀번호가 8자 미만이면 400과 message 배열', async () => {
      const res = await http()
        .post('/api/auth/signup')
        .send({ email: 'not-an-email', password: 'short' })
        .expect(400);

      const { message } = res.body as { message: string[] };
      expect(message).toEqual(
        expect.arrayContaining([
          '올바른 이메일 형식이 아닙니다.',
          '비밀번호는 8자 이상이어야 합니다.',
        ]),
      );
    });

    it('DTO에 없는 필드가 오면 400', async () => {
      await http()
        .post('/api/auth/signup')
        .send({ email: `x-${email}`, password, passwordConfirm: password })
        .expect(400);
    });
  });

  describe('login', () => {
    it('비밀번호가 틀린 경우와 없는 이메일의 401 메시지가 같다', async () => {
      const wrong = await http()
        .post('/api/auth/login')
        .send({ email, password: 'wrong-password' })
        .expect(401);
      const unknown = await http()
        .post('/api/auth/login')
        .send({ email: `ghost-${email}`, password })
        .expect(401);

      expect(wrong.body).toMatchObject({ message: '이메일 또는 비밀번호가 올바르지 않습니다.' });
      expect((unknown.body as { message: string }).message).toBe(
        (wrong.body as { message: string }).message,
      );
      expect(wrong.headers['set-cookie']).toBeUndefined();
    });

    it('200과 { accessToken, user }, refresh 쿠키', async () => {
      const res = await http().post('/api/auth/login').send({ email, password }).expect(200);

      const body = res.body as AuthBody;
      expect(body.user).toEqual({ id: userId, email });
      accessToken = body.accessToken;
      loginCookie = cookiePair(refreshSetCookie(res));
      expect(loginCookie).not.toBe(signupCookie);
    });
  });

  describe('me', () => {
    it('Bearer 토큰이 없으면 401', async () => {
      await http().get('/api/auth/me').expect(401);
    });

    it('위조된 토큰이면 401', async () => {
      await http().get('/api/auth/me').set('Authorization', `Bearer ${accessToken}x`).expect(401);
    });

    it('{ id, email, createdAt }을 돌려준다', async () => {
      const res = await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);

      expect(res.body).toEqual({ id: userId, email, createdAt: expect.any(String) as string });
    });
  });

  describe('refresh', () => {
    it('쿠키가 없으면 401', async () => {
      await http().post('/api/auth/refresh').expect(401);
    });

    it('새 accessToken을 주고 refresh 쿠키를 바꾼다(rotation)', async () => {
      const res = await http().post('/api/auth/refresh').set('Cookie', loginCookie).expect(200);

      const body = res.body as AuthBody;
      expect(body.user).toEqual({ id: userId, email });
      rotatedCookie = cookiePair(refreshSetCookie(res));
      expect(rotatedCookie).not.toBe(loginCookie);

      await http()
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${body.accessToken}`)
        .expect(200);
    });

    it('이미 rotation된 쿠키를 다시 쓰면 401, 쿠키를 지우고 그 사용자의 토큰을 모두 폐기한다', async () => {
      const reuse = await http().post('/api/auth/refresh').set('Cookie', loginCookie).expect(401);
      expect(refreshSetCookie(reuse)).toMatch(/Expires=Thu, 01 Jan 1970/);

      // 정상 사용자가 갖고 있던 최신 토큰과 가입 때 받은 토큰도 함께 폐기됩니다.
      await http().post('/api/auth/refresh').set('Cookie', rotatedCookie).expect(401);
      await http().post('/api/auth/refresh').set('Cookie', signupCookie).expect(401);

      const active = await prisma.refreshToken.count({ where: { userId, revokedAt: null } });
      expect(active).toBe(0);
    });
  });

  describe('logout', () => {
    it('204로 토큰을 폐기하고 쿠키를 지운다. 이후 refresh는 401', async () => {
      const login = await http().post('/api/auth/login').send({ email, password }).expect(200);
      const cookie = cookiePair(refreshSetCookie(login));

      const res = await http().post('/api/auth/logout').set('Cookie', cookie).expect(204);
      const cleared = refreshSetCookie(res);
      expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(cleared).toMatch(/Path=\/api\/auth(;|$)/);

      await http().post('/api/auth/refresh').set('Cookie', cookie).expect(401);
    });

    it('로그아웃된 쿠키를 다시 쓰면 401과 쿠키 삭제만 하고, 다른 기기의 세션은 유지한다', async () => {
      const deviceA = cookiePair(
        refreshSetCookie(
          await http().post('/api/auth/login').send({ email, password }).expect(200),
        ),
      );
      const deviceB = cookiePair(
        refreshSetCookie(
          await http().post('/api/auth/login').send({ email, password }).expect(200),
        ),
      );

      await http().post('/api/auth/logout').set('Cookie', deviceA).expect(204);
      const retry = await http().post('/api/auth/refresh').set('Cookie', deviceA).expect(401);
      expect(refreshSetCookie(retry)).toMatch(/Expires=Thu, 01 Jan 1970/);

      // 재사용 감지(전체 폐기)가 아니므로 B 기기는 계속 refresh할 수 있습니다.
      await http().post('/api/auth/refresh').set('Cookie', deviceB).expect(200);
    });

    it('쿠키가 없어도 204', async () => {
      await http().post('/api/auth/logout').expect(204);
    });
  });

  it('FRONTEND_ORIGIN에서 온 preflight에 credentials CORS를 허용한다', async () => {
    const origin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';

    const res = await http()
      .options('/api/auth/login')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(res.status).toBeLessThan(300);
    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
});

describe('POST /api/auth/refresh (e2e, DB 장애)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    // refresh 토큰 조회가 실패하는 일시적 DB 장애를 흉내 냅니다.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        refreshToken: { findUnique: () => Promise.reject(new Error('connection timeout')) },
      })
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('500이면 정상 refresh 쿠키를 지우지 않는다', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=still-valid-token`)
      .expect(500);

    expect(res.headers['set-cookie']).toBeUndefined();
  });
});
