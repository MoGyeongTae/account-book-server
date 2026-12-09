import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * 실제 DB(DATABASE_URL)에 연결해서 확인합니다.
 * 로컬에서는 `npm run db:up`으로 docker Postgres를 먼저 띄우세요.
 */
describe('GET /api/health (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('DB에 연결되면 200과 ok/up을 돌려준다', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);

    expect(res.body).toMatchObject({ status: 'ok', database: 'up' });
    expect(typeof res.body.uptime).toBe('number');
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('global prefix 밖의 경로는 404다', async () => {
    await request(app.getHttpServer()).get('/health').expect(404);
  });

  it('FRONTEND_ORIGIN에 대해 credentials CORS 헤더를 준다', async () => {
    const origin = process.env.FRONTEND_ORIGIN ?? 'http://localhost:3000';

    const res = await request(app.getHttpServer()).get('/api/health').set('Origin', origin);

    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
});

describe('GET /api/health (e2e, DB 장애)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    // DB 없이도 돌도록 PrismaService를 실패하는 가짜로 바꿉니다.
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: () => Promise.reject(new Error('connection refused')) })
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('DB 쿼리가 실패하면 503과 error/down을 돌려준다', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(503);

    expect(res.body).toMatchObject({ status: 'error', database: 'down' });
  });
});
