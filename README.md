# account-book-server

가계부([account-book](https://github.com/MoGyeongTae/account-book)) 백엔드 서버입니다. NestJS, Prisma, Supabase(PostgreSQL)를 씁니다.

## 기술 스택

- NestJS 11, TypeScript, Node.js 20 이상, npm
- Prisma 6 + PostgreSQL (Supabase)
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
├── common/              # 공용 유틸 (기간 문자열 파싱 등)
├── prisma/              # PrismaService / PrismaModule (전역)
├── health/              # GET /api/health
├── users/               # UsersService (사용자 조회·생성)
├── auth/                # /api/auth: 회원가입, 로그인, refresh, 로그아웃, 내 정보
│   ├── guards/          # JwtAuthGuard (Bearer access JWT 검증)
│   ├── decorators/      # @CurrentUser()
│   └── strategies/      # passport-jwt 전략
├── categories/          # 카테고리 상수(단일 출처), GET /api/categories
├── transactions/        # /api/transactions: 거래 내역 CRUD
├── summary/             # GET /api/summary/monthly: 월별 요약
└── budgets/             # /api/budgets: 월 예산 (이월), 예산 시작일 설정
prisma/schema.prisma     # datasource(url, directUrl), User(예산 시작일 포함), RefreshToken, Transaction, MonthlyBudget
prisma/migrations/       # 커밋된 마이그레이션 SQL
test/                    # e2e 테스트
```

## 빠른 시작 (Supabase)

### 1. 설치

```bash
npm install            # postinstall에서 prisma generate가 실행됩니다
cp .env.example .env
```

### 2. `.env`에 Supabase 접속 정보 넣기

Supabase 대시보드의 **Connect** 화면에서 접속 문자열을 가져와 `.env`의 `<...>` 부분을 채웁니다.

| 변수           | 용도                           | 값                                                                           |
| -------------- | ------------------------------ | ---------------------------------------------------------------------------- |
| `DATABASE_URL` | 앱 런타임 연결                 | Transaction pooler, 포트 **6543**, 끝에 `?pgbouncer=true&connection_limit=1` |
| `DIRECT_URL`   | 마이그레이션(`prisma migrate`) | 직결, 포트 **5432**                                                          |

```env
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=1
DIRECT_URL=postgresql://postgres:<password>@db.<project-ref>.supabase.co:5432/postgres
```

> 직결 호스트(`db.<project-ref>.supabase.co`)는 IPv6 전용입니다. IPv4만 되는 환경이면 `DIRECT_URL`에 Session pooler 주소(pooler 호스트의 5432 포트)를 넣으세요.

> ⚠️ 개발과 테스트에는 **운영 데이터가 없는 개발/테스트용 Supabase 프로젝트**(또는 별도 DB URL)를 쓰세요. 마이그레이션과 e2e 테스트가 그 DB에 그대로 실행됩니다.

### 3. 마이그레이션 적용

저장소에 커밋된 마이그레이션(`prisma/migrations/`)을 Supabase DB에 적용합니다.

```bash
npm run prisma:deploy    # prisma migrate deploy (DIRECT_URL로 연결)
```

- `migrate deploy`는 아직 적용하지 않은 마이그레이션만 순서대로 적용합니다. 데이터를 지우거나 새 마이그레이션을 만들지 않으므로 Supabase(개발·운영 모두)에는 이 명령을 씁니다.
- 적용되면 Supabase 대시보드 **Table Editor**에 `users`, `refresh_tokens`, `transactions`, `monthly_budgets` 테이블과 `_prisma_migrations` 테이블이 보입니다.
- 네 테이블 모두 RLS(Row Level Security)를 켜 두었습니다. 서버(Prisma, `postgres` 계정)는 그대로 읽고 쓰지만, Supabase Data API(anon/authenticated 키)로는 접근할 수 없습니다. 비밀번호 해시가 외부로 새지 않게 하려는 설정이니 끄지 마세요.
- 연결 오류가 나면 `DIRECT_URL`을 확인하세요(위의 IPv4 안내 참고).

`prisma/schema.prisma`를 고쳐 **새 마이그레이션을 만들 때**만 `npm run prisma:migrate`(`prisma migrate dev`)를 씁니다. 이 명령은 DB를 초기화할 수 있으니 버리는 개발용 DB에서만 실행하세요.

### 4. 서버 실행

```bash
npm run start:dev      # http://localhost:4000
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

| 변수                     | 필수 | 기본값                  | 설명                                    |
| ------------------------ | ---- | ----------------------- | --------------------------------------- |
| `NODE_ENV`               |      | `development`           | `development` \| `production` \| `test` |
| `PORT`                   |      | `4000`                  | 서버 포트                               |
| `FRONTEND_ORIGIN`        |      | `http://localhost:3000` | CORS 허용 origin (`credentials: true`)  |
| `DATABASE_URL`           | ✅   |                         | 런타임 DB 연결 (`postgresql://`)        |
| `DIRECT_URL`             | ✅   |                         | 마이그레이션용 직결 (`postgresql://`)   |
| `JWT_ACCESS_SECRET`      | ✅   |                         | access JWT 서명 키 (32자 이상)          |
| `JWT_ACCESS_EXPIRES_IN`  | ✅   |                         | access JWT 유효 기간 (예: `15m`)        |
| `JWT_REFRESH_SECRET`     | ✅   |                         | refresh 토큰 해시 키 (32자 이상)        |
| `JWT_REFRESH_EXPIRES_IN` | ✅   |                         | refresh 토큰 유효 기간 (예: `14d`)      |

기간은 양의 정수와 단위(`ms`, `s`, `m`, `h`, `d`)로 쓰고, 1초 이상이어야 합니다. 비밀 값은 아래 명령으로 만들고, access와 refresh에 서로 다른 값을 넣으세요(같으면 서버가 시작되지 않습니다).

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

`.env`는 커밋하지 않습니다. 새 변수를 추가하면 `.env.example`과 `src/config/env.validation.ts`를 함께 고칩니다.

## 스크립트

| 명령                                   | 설명                                |
| -------------------------------------- | ----------------------------------- |
| `npm run start:dev`                    | 개발 서버 (watch)                   |
| `npm run build` / `npm run start:prod` | 빌드 / 빌드 결과 실행               |
| `npm run lint` / `npm run format`      | ESLint / Prettier                   |
| `npm test`                             | 단위 테스트 (DB 불필요)             |
| `npm run test:e2e`                     | e2e 테스트 (**DB 필요**, 아래 참고) |
| `npm run prisma:deploy`                | 커밋된 마이그레이션 적용 (Supabase) |
| `npm run prisma:migrate`               | 새 마이그레이션 생성 (개발 DB 전용) |
| `npm run prisma:studio`                | Prisma Studio                       |

## 테스트

```bash
npm test            # 단위 테스트. DB 없이 돕니다
npm run test:e2e    # e2e 테스트. 실제 DB에 연결합니다
```

e2e 테스트는 `.env`의 `DATABASE_URL`/`DIRECT_URL`(셸 환경 변수가 있으면 그 값이 우선)로 실제 DB에 연결합니다. **실데이터를 건드리지 않도록 개발/테스트용 Supabase 프로젝트나 별도 DB URL로 실행하세요.** 인증·거래 내역·예산·예산 시작일 e2e는 `e2e-<무작위>@example.com` 사용자를 만들고, 끝나면 지웁니다(거래 내역과 예산은 사용자와 함께 지워집니다). 예산 e2e는 그 DB에 `e2e_migrate_<무작위>` 스키마를 잠시 만들어 `prisma migrate deploy`를 빈 상태부터 적용하고, `prisma migrate diff`로 `schema.prisma`와 차이가 없는지 확인한 뒤 스키마를 지웁니다(`DIRECT_URL`, 없으면 `DATABASE_URL` 사용). 실행 전에 그 DB에 마이그레이션이 적용되어 있어야 합니다(`npm run prisma:deploy`).

```bash
# 예: 테스트용 DB를 셸 환경 변수로 지정해서 실행
DATABASE_URL="<테스트 DB pooler URL>" DIRECT_URL="<테스트 DB 직결 URL>" npm run test:e2e
```

## API 규칙

- 모든 API는 `/api` 아래에 있습니다. Swagger만 `/docs`에 있습니다.
- 전역 `ValidationPipe`(`whitelist`, `forbidNonWhitelisted`, `transform`)를 씁니다. DTO에 없는 필드가 오면 400을 돌려줍니다.
- 에러 본문은 Nest 기본 형식 `{ statusCode, message, error }`입니다. 검증 에러의 `message`는 문자열 배열, 그 밖에는 문자열입니다.

## 인증

access 토큰은 **응답 본문 + `Authorization: Bearer` 헤더**, refresh 토큰은 **httpOnly 쿠키**로 주고받습니다.

| 토큰    | 형식               | 유효 기간 | 전달                                                                                       |
| ------- | ------------------ | --------- | ------------------------------------------------------------------------------------------ |
| access  | JWT (HS256)        | 15분      | 응답 본문 `accessToken` → 요청 헤더 `Authorization: Bearer <token>`                        |
| refresh | 무작위 불투명 토큰 | 14일      | 쿠키 `refresh_token` (`HttpOnly`, `SameSite=Lax`, `Path=/api/auth`, production만 `Secure`) |

- 비밀번호는 argon2id로 해시합니다.
- DB(`refresh_tokens`)에는 refresh 토큰의 HMAC-SHA256 해시만 저장합니다.
- `/api/auth/refresh`를 호출할 때마다 refresh 토큰을 새로 바꿉니다(rotation). rotation으로 이미 바뀐 토큰이 다시 오면 탈취로 보고 그 사용자의 refresh 토큰을 모두 폐기합니다(재사용 감지). 이때 사용자는 모든 기기에서 다시 로그인해야 합니다.
- 로그아웃으로 폐기된 토큰이 다시 오면 401과 쿠키 삭제만 합니다. 다른 기기의 세션은 그대로 유지됩니다.
- 쿠키 path가 `/api/auth`라서 refresh 쿠키는 인증 API에만 실립니다. 다른 API는 Bearer 토큰만 봅니다.

### 엔드포인트

| 메서드 | 경로                | 인증   | 성공                                                 | 실패                                                  |
| ------ | ------------------- | ------ | ---------------------------------------------------- | ----------------------------------------------------- |
| POST   | `/api/auth/signup`  |        | 201 `{ accessToken, user: { id, email } }` + 쿠키    | 400 형식 오류, 409 이미 가입된 이메일                 |
| POST   | `/api/auth/login`   |        | 200 `{ accessToken, user: { id, email } }` + 쿠키    | 401 이메일 또는 비밀번호 틀림 (구분하지 않음)         |
| POST   | `/api/auth/refresh` | 쿠키   | 200 `{ accessToken, user: { id, email } }` + 새 쿠키 | 401 (쿠키를 지움). 500 등 일시적 오류에는 쿠키를 남김 |
| POST   | `/api/auth/logout`  | 쿠키   | 204 (토큰 폐기, 쿠키 삭제)                           | 쿠키가 없어도 204                                     |
| GET    | `/api/auth/me`      | Bearer | 200 `{ id, email, createdAt }`                       | 401                                                   |

- 요청 본문(signup, login): `{ "email": string, "password": string }`. 이메일은 앞뒤 공백을 지우고 소문자로 바꿔 저장·비교합니다. 비밀번호는 가입 시 8~128자입니다.
- 가입하면 바로 로그인된 상태가 됩니다(login과 같은 응답과 쿠키).

```bash
# 가입 → 쿠키를 cookies.txt에 저장
curl -i -c cookies.txt -X POST http://localhost:4000/api/auth/signup \
  -H 'Content-Type: application/json' -d '{"email":"me@example.com","password":"password123"}'

# 내 정보 (accessToken은 위 응답 본문의 값)
curl http://localhost:4000/api/auth/me -H 'Authorization: Bearer <accessToken>'

# access 토큰 재발급 (쿠키 사용, 새 쿠키로 갱신)
curl -b cookies.txt -c cookies.txt -X POST http://localhost:4000/api/auth/refresh

# 로그아웃
curl -b cookies.txt -c cookies.txt -X POST http://localhost:4000/api/auth/logout
```

> `NODE_ENV=production`이면 쿠키에 `Secure`가 붙어 HTTPS에서만 오갑니다. 로컬(http)에서는 `NODE_ENV=development`로 실행하세요.

### 다음 단계에서 인증 붙이기

```ts
import { Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';

@UseGuards(JwtAuthGuard)
@Get()
list(@CurrentUser() user: AuthUser) {
  // user.id, user.email
}
```

`@CurrentUser('id')`처럼 필드 이름을 주면 그 값만 받습니다.

### 프론트(account-book) 연동

프론트 `.env.local`에 서버 주소를 **`/api`까지 포함해서** 넣습니다. 프론트는 이 값 뒤에 `/auth/login`, `/auth/signup`을 붙여 호출합니다.

```env
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api
```

- 서버 `.env`의 `FRONTEND_ORIGIN`은 프론트 주소(기본 `http://localhost:3000`)와 정확히 같아야 합니다. CORS가 이 origin만 `credentials: true`로 허용합니다.
- 프론트는 `fetch(..., { credentials: "include" })`로 호출해야 refresh 쿠키가 저장되고 전송됩니다. refresh/logout 호출에도 같은 옵션이 필요합니다.
- 토큰 저장 방식(오너 확정):
  - access 토큰은 프론트가 `localStorage`에 저장하고, API 요청마다 `Authorization: Bearer <accessToken>` 헤더로 보냅니다.
  - refresh 토큰은 httpOnly 쿠키로만 오가므로 프론트 코드에서 읽거나 저장하지 않습니다.
  - API가 401을 주면(access 토큰 만료 등) `POST /api/auth/refresh`(`credentials: "include"`)로 새 access 토큰을 받아 `localStorage`를 갱신하고 원래 요청을 다시 보냅니다. refresh도 401이면 `localStorage`의 토큰을 지우고 로그인 화면으로 보냅니다.
  - 로그아웃할 때는 `POST /api/auth/logout`(`credentials: "include"`)을 호출하고 `localStorage`의 access 토큰도 지웁니다.
- refresh 토큰은 호출할 때마다 바뀌므로, 여러 요청이 동시에 401을 받아도 refresh는 한 번만 호출하고 나머지는 그 결과를 기다리게 하세요. 같은 쿠키로 refresh가 동시에 여러 번 나가면 재사용으로 판정되어 모든 기기에서 로그아웃됩니다.
- refresh가 500 같은 일시적 오류로 실패하면 서버는 쿠키를 지우지 않습니다. 이때는 로그아웃시키지 말고 잠시 뒤 다시 시도해도 됩니다.
- `SameSite=Lax` 쿠키라서 프론트와 API가 **같은 사이트**여야 합니다. 로컬의 `localhost:3000` ↔ `localhost:4000`은 같은 사이트입니다. 배포할 때는 `app.example.com`과 `api.example.com`처럼 같은 등록 도메인 아래에 두세요. 서로 다른 도메인(예: `*.vercel.app`과 `*.onrender.com`)이면 쿠키가 전송되지 않습니다.

## 거래 내역

모든 API에 `Authorization: Bearer <accessToken>`이 필요하고(없으면 401), 로그인한 사용자 본인의 데이터만 다룹니다.

| 메서드 | 경로                                 | 성공                      | 실패                                                  |
| ------ | ------------------------------------ | ------------------------- | ----------------------------------------------------- |
| GET    | `/api/transactions?month=YYYY-MM`    | 200 `Transaction[]`       | 400 형식 오류                                         |
| GET    | `/api/transactions?from=...&to=...`  | 200 `Transaction[]`       | 400 형식 오류, from > to, 1년 초과, month와 동시 사용 |
| POST   | `/api/transactions`                  | 201 `Transaction`         | 400 형식 오류, type과 category 불일치                 |
| PATCH  | `/api/transactions/:id`              | 200 `Transaction`         | 400 (id가 UUID가 아님 포함), 404 없거나 남의 내역     |
| DELETE | `/api/transactions/:id`              | 204                       | 400 id가 UUID가 아님, 404 없거나 남의 내역            |
| GET    | `/api/summary/monthly?month=YYYY-MM` | 200 예산 월 요약          | 400 형식 오류                                         |
| GET    | `/api/categories`                    | 200 `{ income, expense }` |                                                       |

`Transaction`은 프론트 타입과 같은 모양입니다.

```json
{
  "id": "uuid",
  "type": "expense",
  "date": "2026-12-10",
  "category": "FOOD",
  "amount": 12000,
  "memo": "점심"
}
```

- `type`: `income` \| `expense`
- `category`: type에 맞는 코드만 받습니다. 맞지 않으면(예: `income` + `FOOD`) 400입니다. PATCH에서 하나만 보내도 기존 값과 합쳐서 검사합니다.
  - income: `SALARY`(급여), `SIDE_INCOME`(부수입), `INTEREST`(이자), `ALLOWANCE`(용돈), `REFUND`(환불)
  - expense: `FOOD`(식비), `TRANSPORT`(교통), `SHOPPING`(쇼핑), `SUBSCRIPTION`(구독), `MEDICAL`(의료)
- `date`: `YYYY-MM-DD` 문자열. DB에는 `date` 컬럼으로 저장하고, 서버는 UTC 자정으로만 다뤄서 타임존 때문에 날짜가 밀리지 않습니다.
- `amount`: 원 단위 정수, 1 ~ 1,000,000,000 (DB CHECK 제약도 같습니다). 숫자 문자열(`"1000"`)은 받지 않습니다.
- `memo`: 선택, 기본값 `""`, 앞뒤 공백을 지우고 최대 200자.
- POST 본문은 `type`, `date`, `category`, `amount`, `memo`만 받습니다. PATCH는 그중 바꿀 필드만 보냅니다. `null`은 400입니다.
- 목록은 `month` 하나, 또는 `from`과 `to`(양 끝 포함, 최대 1년: `2026-01-01`~`2026-12-31`까지)를 함께 보냅니다. 정렬은 날짜 내림차순, 같은 날짜는 최근에 만든 것이 먼저입니다.
- 없는 id와 남의 내역은 똑같이 404를 돌려줘서 존재 여부를 드러내지 않습니다.

월별 요약은 DB에서 `GROUP BY`로 집계합니다. `byCategory`와 `byDate`에는 내역이 있는 항목만 들어갑니다. 집계 기간은 사용자의 **예산 시작일**로 정한 예산 월 기간(`period`)입니다([예산 시작일과 예산 기간](#예산-시작일과-예산-기간) 참고). 시작일이 기본값 1이면 그 달 1일 ~ 말일입니다.

```json
{
  "month": "2026-12",
  "incomeTotal": 3000000,
  "expenseTotal": 62000,
  "balance": 2938000,
  "byCategory": [
    { "type": "income", "category": "SALARY", "total": 3000000 },
    { "type": "expense", "category": "SUBSCRIPTION", "total": 50000 },
    { "type": "expense", "category": "FOOD", "total": 12000 }
  ],
  "byDate": [
    { "date": "2026-12-01", "income": 3000000, "expense": 50000 },
    { "date": "2026-12-10", "income": 0, "expense": 12000 }
  ],
  "cycleStartDay": 1,
  "period": { "from": "2026-12-01", "to": "2026-12-31" }
}
```

- `byCategory`: income 먼저, 같은 type 안에서는 합계 내림차순.
- `byDate`: 날짜 오름차순. 시작일이 1이 아니면 두 달에 걸칩니다(예: 시작일 25의 2026-12는 `2026-11-25` ~ `2026-12-24`).
- `cycleStartDay`, `period`: 집계에 쓴 예산 시작일과 기간(양 끝 포함).

카테고리 목록(`GET /api/categories`)은 `{ "income": [{ "code": "SALARY", "label": "급여" }, ...], "expense": [...] }`입니다. 코드와 라벨은 `src/categories/categories.constants.ts` 한 곳에 있고, 프론트 `app/_constants/categories.ts`와 같아야 합니다(단위 테스트가 확인합니다).

## 월 예산

모든 API에 `Authorization: Bearer <accessToken>`이 필요하고(없으면 401), 로그인한 사용자 본인의 예산만 다룹니다.

| 메서드 | 경로                         | 성공                    | 실패                                                    |
| ------ | ---------------------------- | ----------------------- | ------------------------------------------------------- |
| GET    | `/api/budgets?month=YYYY-MM` | 200 `Budget` + 기간     | 400 month가 없거나 형식 오류                            |
| PUT    | `/api/budgets/:month`        | 200 `Budget`            | 400 month 형식 오류, amount가 정수/null이 아님, 범위 밖 |
| DELETE | `/api/budgets/:month`        | 204 (기록이 없어도 204) | 400 month 형식 오류                                     |
| GET    | `/api/budgets/settings`      | 200 `{ cycleStartDay }` |                                                         |
| PUT    | `/api/budgets/settings`      | 200 `{ cycleStartDay }` | 400 cycleStartDay가 없거나 1 ~ 28 정수가 아님           |

```json
{
  "month": "2027-02",
  "amount": 500000,
  "isInherited": true,
  "sourceMonth": "2026-12",
  "cycleStartDay": 1,
  "period": { "from": "2027-02-01", "to": "2027-02-28" }
}
```

`GET /api/budgets`만 `cycleStartDay`와 `period`를 함께 돌려줍니다. `PUT /api/budgets/:month` 응답은 `{ month, amount, isInherited, sourceMonth }` 그대로입니다.

- 예산은 **이월**됩니다. 어떤 달에 예산을 정하면, 따로 정한 달이 나오기 전까지 이후 모든 달에 같은 예산이 적용됩니다.
- `GET`은 요청한 달 이하에서 가장 최근 기록을 찾습니다.
  - 기록이 없거나 그 기록이 해제(`amount: null`)면 `{ month, amount: null, isInherited: false, sourceMonth: null }`
  - 그 달 기록이면 `{ month, amount, isInherited: false, sourceMonth: month }`
  - 이전 달 기록이면 `{ month, amount, isInherited: true, sourceMonth: <그 기록의 달> }`
- `PUT` 본문은 `{ "amount": number | null }` 하나만 받습니다(`amount`는 필수).
  - 원 단위 정수, 1 ~ 1,000,000,000 (DB CHECK 제약도 같습니다). 숫자 문자열(`"1000"`)과 소수는 받지 않습니다.
  - `null`이면 그 달부터 예산을 해제합니다. 이후 달도 새로 정하기 전까지 예산이 없습니다.
  - 같은 달을 다시 보내면 값을 바꿉니다(upsert). 응답은 `{ month, amount, isInherited: false, sourceMonth }`이고 `sourceMonth`는 `amount`가 null이면 null, 아니면 그 달입니다.
- `DELETE`는 그 달에 따로 정한 예산(또는 해제) 기록을 지웁니다. 그 달은 다시 이전 달 예산을 이어받습니다. 기록이 없어도 204입니다.
- 예: 2026-12에 50만 원 → 2027-03에 70만 원 → 2027-06에 null이면, 2027-01~02는 50만 원(이월), 2027-03~05는 70만 원, 2027-06부터는 예산 없음. 2027-03을 DELETE하면 2027-03~05도 50만 원을 이어받습니다.
- DB에는 `monthly_budgets`(사용자·월마다 한 행, `(user_id, month)` 유일)로 저장합니다.

### 예산 시작일과 예산 기간

월급날에 맞춰 "이번 달"을 정할 수 있게, 사용자마다 **예산 시작일**(`cycleStartDay`, 1 ~ 28, 기본 1)을 둡니다. 예산 월 `YYYY-MM`이 실제로 덮는 날짜(`period`, 양 끝 포함)는 아래 규칙으로 정합니다.

- 시작일 **1**: 그 달 1일 ~ 말일. 2026-12 → `2026-12-01` ~ `2026-12-31`, 2028-02 → `2028-02-01` ~ `2028-02-29`(윤년)
- 시작일 **2 ~ 28**: 전달 시작일 ~ 그 달 (시작일 - 1)일. 예산 월 이름은 기간이 **끝나는** 달입니다.
  - 시작일 25, 2026-12 → `2026-11-25` ~ `2026-12-24`
  - 시작일 25, 2026-01 → `2025-12-25` ~ `2026-01-24` (해 넘김)
  - 시작일 2, 2026-12 → `2026-11-02` ~ `2026-12-01`
  - 시작일 28, 2028-03 → `2028-02-28` ~ `2028-03-27` (2027-03도 `2027-02-28` ~ `2027-03-27`)
- 29 ~ 31은 받지 않습니다(달마다 없는 날이 생기므로). 그래서 연속한 예산 월은 빈틈이나 겹침 없이 이어집니다.

예산(`GET /api/budgets`), 월별 요약의 합계(`incomeTotal`, `expenseTotal`, `balance`), 카테고리별·날짜별 합계(`byCategory`, `byDate`)가 모두 같은 기간을 씁니다. 시작일을 바꾸면 이후 조회부터 바로 새 기간이 적용되고, 저장된 예산 금액과 거래 내역은 바뀌지 않습니다. 기간 계산은 `src/common/date-only.ts`의 `resolveBudgetPeriod`에 있고, 날짜는 거래 내역과 같이 날짜만(`YYYY-MM-DD`, UTC 자정) 다룹니다.

- `PUT /api/budgets/settings` 본문은 `{ "cycleStartDay": number }` 하나만 받습니다. 1 ~ 28 정수만 받고 0, 29, 소수(`1.5`), 숫자 문자열(`"25"`), 누락은 400입니다(메시지 `예산 시작일은 1 ~ 28 사이의 정수여야 합니다.`).
- 시작일은 사용자마다 따로 저장합니다(`users.budget_cycle_start_day`, DB CHECK 1 ~ 28). 다른 사용자의 요약·예산에는 영향을 주지 않습니다.
- 목록 API(`GET /api/transactions`)는 그대로입니다. 예산 월의 내역을 보려면 응답의 `period`를 `?from=...&to=...`로 넘기세요.

```bash
curl -X PUT http://localhost:4000/api/budgets/settings -H 'Authorization: Bearer <accessToken>' \
  -H 'Content-Type: application/json' -d '{"cycleStartDay":25}'
# {"cycleStartDay":25}

curl 'http://localhost:4000/api/summary/monthly?month=2026-12' -H 'Authorization: Bearer <accessToken>'
# { "month": "2026-12", ..., "cycleStartDay": 25, "period": { "from": "2026-11-25", "to": "2026-12-24" } }
```
