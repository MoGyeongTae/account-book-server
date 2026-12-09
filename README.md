# account-book-server

가계부([account-book](https://github.com/MoGyeongTae/account-book)) 백엔드 서버입니다. NestJS, Prisma, Supabase(PostgreSQL)를 씁니다.

## 기술 스택

- NestJS 11, TypeScript, Node.js 20 이상, npm
- Prisma 6 + PostgreSQL (운영: Supabase, 로컬: docker Postgres)
- `@nestjs/config` + `class-validator`로 환경 변수 검증
- Swagger(OpenAPI) 문서: `/docs`
- ESLint, Prettier, Jest(+ supertest e2e)

## 폴더 구조

```
src/
├── main.ts              # 부트스트랩 (포트, Swagger)
├── app.module.ts        # 루트 모듈
├── app.setup.ts         # 전역 설정: /api prefix, ValidationPipe, CORS, cookie-parser, Swagger
├── config/              # 환경 변수 스키마와 검증
├── prisma/              # PrismaService / PrismaModule (전역)
└── health/              # GET /api/health
prisma/schema.prisma     # datasource(url, directUrl). 모델은 다음 단계에서 추가
test/                    # e2e 테스트
```

## 빠른 시작

```bash
npm install            # postinstall에서 prisma generate가 실행됩니다
cp .env.example .env   # 값을 채웁니다 (아래 두 가지 중 하나)
```

### A. 로컬 docker Postgres로 실행

`.env.example`의 기본값이 로컬 docker Postgres를 가리킵니다. 로컬에서는 `DATABASE_URL`과 `DIRECT_URL`에 같은 값을 넣습니다.

```bash
npm run db:up          # docker compose up -d db (postgres:16, localhost:5432)
npm run start:dev      # http://localhost:4000
```

DB를 내릴 때는 `npm run db:down`을 씁니다. 데이터까지 지우려면 `docker compose down -v`를 씁니다.

### B. Supabase로 실행

Supabase 대시보드의 **Connect** 화면에서 접속 문자열을 가져와 `.env`에 넣습니다.

| 변수           | 용도                           | 값                                                                           |
| -------------- | ------------------------------ | ---------------------------------------------------------------------------- |
| `DATABASE_URL` | 앱 런타임 연결                 | Transaction pooler, 포트 **6543**, 끝에 `?pgbouncer=true&connection_limit=1` |
| `DIRECT_URL`   | 마이그레이션(`prisma migrate`) | 직결, 포트 **5432**                                                          |

```env
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1
DIRECT_URL=postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres
```

> 직결 호스트(`db.<project-ref>.supabase.co`)는 IPv6 전용입니다. IPv4만 되는 환경이면 `DIRECT_URL`에 Session pooler 주소(pooler 호스트의 5432 포트)를 넣으세요.

```bash
npm run start:dev
```

### 확인

- 헬스 체크: <http://localhost:4000/api/health>
- Swagger: <http://localhost:4000/docs>

```bash
curl http://localhost:4000/api/health
# {"status":"ok","database":"up","uptime":3.21,"timestamp":"2026-01-01T00:00:00.000Z"}
```

DB에 연결할 수 없으면 `503`과 `{"status":"error","database":"down", ...}`을 돌려줍니다.

## 환경 변수

앱이 시작할 때 검증합니다. 값이 잘못되면 어떤 변수가 문제인지 출력하고 종료합니다.

| 변수                                            | 필수 | 기본값                  | 설명                                    |
| ----------------------------------------------- | ---- | ----------------------- | --------------------------------------- |
| `NODE_ENV`                                      |      | `development`           | `development` \| `production` \| `test` |
| `PORT`                                          |      | `4000`                  | 서버 포트                               |
| `FRONTEND_ORIGIN`                               |      | `http://localhost:3000` | CORS 허용 origin (`credentials: true`)  |
| `DATABASE_URL`                                  | ✅   |                         | 런타임 DB 연결 (`postgresql://`)        |
| `DIRECT_URL`                                    | ✅   |                         | 마이그레이션용 직결 (`postgresql://`)   |
| `JWT_ACCESS_SECRET` / `JWT_ACCESS_EXPIRES_IN`   |      |                         | 인증 단계에서 사용 (지금은 자리 표시자) |
| `JWT_REFRESH_SECRET` / `JWT_REFRESH_EXPIRES_IN` |      |                         | 인증 단계에서 사용 (지금은 자리 표시자) |

`.env`는 커밋하지 않습니다. 새 변수를 추가하면 `.env.example`과 `src/config/env.validation.ts`를 함께 고칩니다.

## 스크립트

| 명령                                   | 설명                                           |
| -------------------------------------- | ---------------------------------------------- |
| `npm run start:dev`                    | 개발 서버 (watch)                              |
| `npm run build` / `npm run start:prod` | 빌드 / 빌드 결과 실행                          |
| `npm run lint` / `npm run format`      | ESLint / Prettier                              |
| `npm test`                             | 단위 테스트 (DB 불필요)                        |
| `npm run test:e2e`                     | e2e 테스트 (**DB 필요**: `npm run db:up` 먼저) |
| `npm run db:up` / `npm run db:down`    | 로컬 docker Postgres 시작 / 중지               |
| `npm run prisma:migrate`               | 마이그레이션 생성·적용 (개발)                  |
| `npm run prisma:deploy`                | 마이그레이션 적용 (운영)                       |
| `npm run prisma:studio`                | Prisma Studio                                  |

## API 규칙

- 모든 API는 `/api` 아래에 있습니다. Swagger만 `/docs`에 있습니다.
- 전역 `ValidationPipe`(`whitelist`, `forbidNonWhitelisted`, `transform`)를 씁니다. DTO에 없는 필드가 오면 400을 돌려줍니다.
- 인증(다음 단계): access JWT는 `Authorization: Bearer` 헤더로, refresh 토큰은 httpOnly 쿠키로 주고받습니다. 이를 위해 `cookie-parser`와 `credentials: true` CORS를 미리 켜 두었습니다.
