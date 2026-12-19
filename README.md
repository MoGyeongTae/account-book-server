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
├── categories/          # 사용자별 카테고리 CRUD(/api/categories), 기본 카테고리·색상 프리셋 상수
├── transactions/        # /api/transactions: 거래 내역 CRUD, 검색(/search)
├── summary/             # GET /api/summary/monthly: 월별 요약, GET /api/summary/trend: 월별 추이
├── budgets/             # /api/budgets: 월 예산 (이월), 예산 시작일 설정
├── recurring/           # /api/recurring: 반복 수입/지출 규칙, 예정 항목 계산(recurring-projection.ts)
└── installments/        # /api/installments: 무이자 할부, 회차 계산(installment-schedule.ts)
prisma/schema.prisma     # datasource(url, directUrl), User(예산 시작일 포함), RefreshToken, Transaction, MonthlyBudget, RecurringRule, RecurringSkip, InstallmentPlan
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
- 적용되면 Supabase 대시보드 **Table Editor**에 `users`, `refresh_tokens`, `transactions`, `monthly_budgets`, `recurring_rules`, `recurring_skips`, `installment_plans` 테이블과 `_prisma_migrations` 테이블이 보입니다.
- 일곱 테이블 모두 RLS(Row Level Security)를 켜 두었습니다. 서버(Prisma, `postgres` 계정)는 그대로 읽고 쓰지만, Supabase Data API(anon/authenticated 키)로는 접근할 수 없습니다. 비밀번호 해시가 외부로 새지 않게 하려는 설정이니 끄지 마세요.
- 연결 오류가 나면 `DIRECT_URL`을 확인하세요(위의 IPv4 안내 참고).

`prisma/schema.prisma`를 고쳐 **새 마이그레이션을 만들 때**만 `npm run prisma:migrate`(`prisma migrate dev`)를 씁니다. 이 명령은 DB를 초기화할 수 있으니 버리는 개발용 DB에서만 실행하세요.

### 4. 서버 실행

```bash
npm run start:dev      # http://localhost:4000
```

### 확인

- 헬스 체크: <http://localhost:4000/api/health>
- Swagger: <http://localhost:4000/docs> (`NODE_ENV=production`에서는 기본으로 꺼집니다. `SWAGGER_ENABLED=true`로 켤 수 있습니다)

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
| `SWAGGER_ENABLED`        |      | (production만 끔)       | Swagger(`/docs`) 노출 (`true`\|`false`) |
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

## 운영 배포

AWS Lightsail(Docker + Caddy) 배포 방법은 [deploy/README.md](deploy/README.md)를 보세요. 루트의 `Dockerfile`로 운영 이미지를 만들고, `deploy/docker-compose.prod.yml`로 API와 HTTPS 리버스 프록시(Caddy)를 띄웁니다. 마이그레이션은 자동으로 돌지 않으며 가이드의 별도 명령으로 실행합니다.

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

e2e 테스트는 `.env`의 `DATABASE_URL`/`DIRECT_URL`(셸 환경 변수가 있으면 그 값이 우선)로 실제 DB에 연결합니다. **실데이터를 건드리지 않도록 개발/테스트용 Supabase 프로젝트나 별도 DB URL로 실행하세요.** 인증·거래 내역·검색·예산·예산 시작일·반복 규칙·할부 e2e는 `e2e-<무작위>@example.com` 사용자를 만들고, 끝나면 지웁니다(거래 내역, 예산, 반복 규칙, 할부는 사용자와 함께 지워집니다). 예산 e2e는 그 DB에 `e2e_migrate_<무작위>` 스키마를 잠시 만들어 `prisma migrate deploy`를 빈 상태부터 적용하고, `prisma migrate diff`로 `schema.prisma`와 차이가 없는지 확인한 뒤 스키마를 지웁니다(`DIRECT_URL`, 없으면 `DATABASE_URL` 사용). 실행 전에 그 DB에 마이그레이션이 적용되어 있어야 합니다(`npm run prisma:deploy`).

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

## 카테고리

수입/지출 카테고리는 **사용자마다** 따로 가집니다. 가입하면 기본 카테고리 10개가 사용자 생성과 같은 DB 트랜잭션 안에서 만들어집니다. 모든 API에 `Authorization: Bearer <accessToken>`이 필요하고, 다른 사람의 카테고리나 없는 id는 404입니다.

| 메서드 | 경로                                               | 성공             | 실패                                                                                    |
| ------ | -------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------- |
| GET    | `/api/categories`                                  | 200 `Categories` |                                                                                         |
| POST   | `/api/categories`                                  | 201 `Category`   | 400 형식 오류, 그 유형이 이미 10개, 409 같은 유형에 같은 이름                           |
| PATCH  | `/api/categories/reorder`                          | 200 `Categories` | 400 형식 오류, id 집합이 그 유형의 내 카테고리와 다름                                   |
| PATCH  | `/api/categories/:id`                              | 200 `Category`   | 400 형식 오류(`type`을 보내면 400), 404 없거나 남의 카테고리, 409 같은 유형에 같은 이름 |
| DELETE | `/api/categories/:id?replacementCategoryId=<uuid>` | 204              | 400 마지막 1개, 쓰는 항목이 있는데 대체 없음, 대체가 잘못됨, 404 없거나 남의 카테고리   |

```json
{
  "income": [
    {
      "id": "uuid",
      "type": "income",
      "name": "급여",
      "color": "teal",
      "sortOrder": 0,
      "usageCount": { "transactions": 12, "recurringRules": 1, "installments": 0, "total": 13 }
    }
  ],
  "expense": [],
  "limits": { "min": 1, "max": 10 },
  "colorPresets": [
    "coral",
    "amber",
    "steel",
    "sage",
    "plum",
    "rose",
    "ochre",
    "indigo",
    "teal",
    "slate"
  ]
}
```

- 유형(`income`/`expense`)마다 **1 ~ 10개**입니다. 11번째를 만들면 400, 마지막 1개를 지우면 400입니다.
- `name`: 앞뒤 공백을 지우고 1 ~ 12자(글자 수). 같은 사용자·같은 유형 안에서 겹치면 409입니다(다른 유형이면 같은 이름 가능).
- `color`: 프리셋 키 10개 중 하나. POST에서 빼면 그 유형에서 아직 안 쓴 프리셋을 위 순서대로 골라 줍니다. 실제 색은 프론트가 키마다 정합니다.
- 목록은 유형마다 `sortOrder` 오름차순(같으면 만든 순서)입니다. 새 카테고리는 맨 뒤(`최댓값 + 1`)에 붙습니다.
- `usageCount`: 이 카테고리를 쓰는 거래 내역(할부 회차, 수정해서 저장한 반복 발생분 포함), 반복 규칙, 할부 계획 수입니다.
- `PATCH /api/categories/:id`는 `name`, `color`만 바꿉니다. 유형은 바꿀 수 없습니다.
- `PATCH /api/categories/reorder` 본문은 `{ "type": "expense", "orderedIds": ["uuid", ...] }`입니다. 그 유형의 내 카테고리 id를 **빠짐없이 한 번씩** 보내야 하고(아니면 400), 앞에서부터 `sortOrder` 0, 1, ...이 됩니다. GET과 같은 전체 목록을 돌려줍니다.
- `DELETE`: 거래·반복·할부는 **항상 유효한 카테고리를 가집니다**(DB `category_id NOT NULL`, FK `ON DELETE RESTRICT`). 쓰는 항목이 있으면 `replacementCategoryId`(같은 유형의 다른 내 카테고리)가 필요하고, 한 DB 트랜잭션 안에서 거래·반복·할부를 모두 그 카테고리로 옮긴 뒤 지웁니다. 쓰는 항목이 없으면 대체 없이 지울 수 있습니다.
- 개수 제한을 지키도록 같은 사용자의 카테고리 추가·순서 변경·삭제는 사용자 행을 잠가 한 번에 하나씩 처리합니다.

기본 카테고리(가입 시, 그리고 옛 고정 카테고리에서 옮긴 기존 사용자):

| 유형    | sortOrder 0 | 1           | 2          | 3          | 4           |
| ------- | ----------- | ----------- | ---------- | ---------- | ----------- |
| expense | 식비 coral  | 교통 steel  | 쇼핑 amber | 구독 plum  | 의료 sage   |
| income  | 급여 teal   | 부수입 sage | 이자 steel | 용돈 amber | 환급 indigo |

마이그레이션 `20261216090000_custom_categories`는 기존 데이터를 잃지 않고 옮깁니다. 기존 사용자마다 위 10개를 만들고, 옛 enum 값(`FOOD`, `SALARY`, ...)을 같은 사용자의 매핑된 기본 카테고리 id로 바꾼 뒤(`FOOD`→식비, `TRANSPORT`→교통, `SHOPPING`→쇼핑, `SUBSCRIPTION`→구독, `MEDICAL`→의료, `SALARY`→급여, `SIDE_INCOME`→부수입, `INTEREST`→이자, `ALLOWANCE`→용돈, `REFUND`→환급), 옛 `category` 컬럼과 `transaction_category` enum을 지웁니다. 매핑이 없는 enum 값이 있거나 옮기지 못한 행이 하나라도 있으면 마이그레이션 전체가 중단(롤백)됩니다.

## 거래 내역

모든 API에 `Authorization: Bearer <accessToken>`이 필요하고(없으면 401), 로그인한 사용자 본인의 데이터만 다룹니다.

| 메서드 | 경로                                       | 성공                | 실패                                                                |
| ------ | ------------------------------------------ | ------------------- | ------------------------------------------------------------------- |
| GET    | `/api/transactions?month=YYYY-MM`          | 200 `Transaction[]` | 400 형식 오류                                                       |
| GET    | `/api/transactions?from=...&to=...`        | 200 `Transaction[]` | 400 형식 오류, from > to, 1년 초과, month와 동시 사용               |
| GET    | `/api/transactions/search?from=...&to=...` | 200 `SearchResult`  | 400 형식 오류, from > to, 732일 초과 ([검색](#거래-내역-검색) 참고) |
| POST   | `/api/transactions`                        | 201 `Transaction`   | 400 형식 오류, 내 카테고리가 아님, 유형 불일치                      |
| PATCH  | `/api/transactions/:id`                    | 200 `Transaction`   | 400 (id가 UUID가 아님 포함), 404 없거나 남의 내역                   |
| DELETE | `/api/transactions/:id`                    | 204                 | 400 id가 UUID가 아님, 404 없거나 남의 내역                          |
| GET    | `/api/summary/monthly?month=YYYY-MM`       | 200 예산 월 요약    | 400 형식 오류                                                       |
| GET    | `/api/summary/trend?month=YYYY-MM`         | 200 월별 추이       | 400 형식 오류, months가 2 ~ 12 정수가 아님                          |

`Transaction`은 프론트 타입과 같은 모양에 반복 규칙 필드 네 개([반복 수입/지출](#반복-수입지출) 참고)와 할부 필드 다섯 개([무이자 할부](#무이자-할부) 참고)가 붙습니다. 직접 만든 내역은 항상 아래처럼 `isRecurring: false`, `null`, `null`, `false`, 할부 필드는 `null` 네 개와 `isPrepaid: false`입니다.

```json
{
  "id": "uuid",
  "type": "expense",
  "date": "2026-12-10",
  "categoryId": "uuid",
  "category": { "id": "uuid", "name": "식비", "color": "coral" },
  "amount": 12000,
  "memo": "점심",
  "isRecurring": false,
  "recurringRuleId": null,
  "recurringMonth": null,
  "isUpcoming": false,
  "installmentPlanId": null,
  "installmentIndex": null,
  "installmentEndIndex": null,
  "installmentTotalMonths": null,
  "isPrepaid": false
}
```

- `type`: `income` \| `expense`
- `categoryId`: 요청에서는 [내 카테고리](#카테고리) id(UUID)를 보냅니다. 다른 사람의 카테고리나 없는 id면 400, `type`과 카테고리 유형이 다르면(예: `income` + 지출 카테고리) 400입니다. PATCH에서 `type`이나 `categoryId` 하나만 보내도 기존 값과 합쳐서 검사합니다.
- 응답에는 `categoryId`와 함께 `category: { id, name, color }`가 들어갑니다(반복 예정 항목 포함). 카테고리 이름이나 색을 바꾸면 이후 응답에 바로 반영됩니다.
- `date`: `YYYY-MM-DD` 문자열. DB에는 `date` 컬럼으로 저장하고, 서버는 UTC 자정으로만 다뤄서 타임존 때문에 날짜가 밀리지 않습니다.
- `amount`: 원 단위 정수, 1 ~ 1,000,000,000 (DB CHECK 제약도 같습니다). 숫자 문자열(`"1000"`)은 받지 않습니다.
- `memo`: 선택, 기본값 `""`, 앞뒤 공백을 지우고 최대 200자.
- POST 본문은 `type`, `date`, `categoryId`, `amount`, `memo`만 받습니다. PATCH는 그중 바꿀 필드만 보냅니다. `null`은 400입니다.
- 목록은 `month` 하나, 또는 `from`과 `to`(양 끝 포함, 최대 1년: `2026-01-01`~`2026-12-31`까지)를 함께 보냅니다. 정렬은 날짜 내림차순, 같은 날짜는 최근에 만든 것이 먼저입니다.
- 없는 id와 남의 내역은 똑같이 404를 돌려줘서 존재 여부를 드러내지 않습니다.
- 할부 회차 내역도 PATCH(금액, 날짜, 카테고리, 메모)와 DELETE(그 회차 한 건만)를 할 수 있습니다. `type`을 `income`으로 바꾸면 400입니다.
- 목록과 요약에는 반복 규칙의 예정 항목이 함께 들어갑니다. `GET /api/transactions`, `GET /api/summary/monthly`, `GET /api/summary/trend`는 모두 아래 쿼리를 선택으로 받습니다([반복 수입/지출](#반복-수입지출) 참고).

  | 쿼리                      | 값              | 기본     | `false`일 때                                                                                       |
  | ------------------------- | --------------- | -------- | -------------------------------------------------------------------------------------------------- |
  | `includeUpcoming`         | `true`\|`false` | `true`   | 날짜가 `today` 뒤인 예정 항목(`isUpcoming: true`)을 뺍니다                                         |
  | `includeRecurringExpense` | `true`\|`false` | `true`   | 반복 지출(`isRecurring: true`, `type: expense`)을 날짜(지난 날, 오늘, 예정)와 관계없이 모두 뺍니다 |
  | `includeRecurringIncome`  | `true`\|`false` | `true`   | 반복 수입(`isRecurring: true`, `type: income`)을 날짜(지난 날, 오늘, 예정)와 관계없이 모두 뺍니다  |
  | `today`                   | `YYYY-MM-DD`    | KST 오늘 | (`isUpcoming` 판단 기준 날짜)                                                                      |

월별 요약은 DB에서 `GROUP BY`로 집계합니다. `byCategory`와 `byDate`에는 내역이 있는 항목만 들어갑니다. 집계 기간은 사용자의 **예산 시작일**로 정한 예산 월 기간(`period`)입니다([예산 시작일과 예산 기간](#예산-시작일과-예산-기간) 참고). 시작일이 기본값 1이면 그 달 1일 ~ 말일입니다.

```json
{
  "month": "2026-12",
  "incomeTotal": 3000000,
  "expenseTotal": 62000,
  "balance": 2938000,
  "byCategory": [
    {
      "type": "income",
      "categoryId": "uuid",
      "categoryName": "급여",
      "categoryColor": "teal",
      "total": 3000000
    },
    {
      "type": "expense",
      "categoryId": "uuid",
      "categoryName": "구독",
      "categoryColor": "plum",
      "total": 50000
    },
    {
      "type": "expense",
      "categoryId": "uuid",
      "categoryName": "식비",
      "categoryColor": "coral",
      "total": 12000
    }
  ],
  "byDate": [
    { "date": "2026-12-01", "income": 3000000, "expense": 50000 },
    { "date": "2026-12-10", "income": 0, "expense": 12000 }
  ],
  "cycleStartDay": 1,
  "period": { "from": "2026-12-01", "to": "2026-12-31" }
}
```

- `byCategory`: `{ type, categoryId, categoryName, categoryColor, total }`. income 먼저, 같은 type 안에서는 합계 내림차순, 같으면 카테고리 순서(`sortOrder`).
- `byDate`: 날짜 오름차순. 시작일이 1이 아니면 두 달에 걸칩니다(예: 시작일 25의 2026-12는 `2026-11-25` ~ `2026-12-24`).
- `cycleStartDay`, `period`: 집계에 쓴 예산 시작일과 기간(양 끝 포함).

### 거래 내역 검색

`GET /api/transactions/search`는 기간 안의 저장된 내역과 반복 규칙의 예정 항목을 목록(`GET /api/transactions`)과 같은 방식으로 합친 뒤, 보낸 조건을 **AND**로 겹쳐 거르고 페이지로 나눠 돌려줍니다.

| 쿼리          | 값                                                   | 기본        | 설명                                                                                                          |
| ------------- | ---------------------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------- |
| `from`, `to`  | `YYYY-MM-DD`                                         | (필수)      | 양 끝 포함. `from <= to`, 양 끝을 포함해 최대 732일                                                           |
| `q`           | 최대 100자                                           |             | 메모 부분 일치(대소문자 무시). 앞뒤 공백을 지우고 비어 있으면 조건 없음. `%`, `_`, `\`도 글자 그대로 찾습니다 |
| `type`        | `expense`\|`income`                                  |             | 거래 유형                                                                                                     |
| `kind`        | `single`\|`recurring`\|`installment`                 |             | 아래 참고                                                                                                     |
| `categoryIds` | UUID 최대 20개                                       |             | 쉼표로 구분(`a,b`)하거나 파라미터를 반복합니다. 하나라도 같으면 일치                                          |
| `sort`        | `date_desc`\|`date_asc`\|`amount_desc`\|`amount_asc` | `date_desc` | 값이 같으면 `amount_*`는 날짜, 그다음 `id`를 같은 방향으로 비교합니다                                         |
| `page`        | 1 이상 정수                                          | `1`         |                                                                                                               |
| `limit`       | 1 ~ 100 정수                                         | `50`        |                                                                                                               |

```json
{
  "items": [],
  "page": 1,
  "limit": 50,
  "totalCount": 0,
  "hasMore": false,
  "summary": { "expense": 0, "income": 0, "balance": 0, "expenseCount": 0, "incomeCount": 0 }
}
```

- `items`는 목록과 같은 `Transaction`입니다. `totalCount`와 `summary`는 현재 페이지가 아니라 **조건에 일치하는 전체 항목** 기준입니다. 마지막 페이지를 넘으면 `items`만 빈 배열입니다.
- `kind`: `recurring`은 정기 내역(`isRecurring: true`)으로, 반복 규칙에서 계산한 항목(id가 `recurring:`으로 시작, 지난 날 포함)과 **수정해서 저장한 발생분**(id는 UUID)을 함께 줍니다. 수정한 회차는 저장된 내역으로 한 번만 나옵니다. `installment`는 할부 회차, `single`은 둘 다 아닌 일반 내역입니다(규칙을 지워 `isRecurring: false`가 된 발생분 포함). 모든 항목은 셋 중 정확히 하나에 들어가므로, 셋을 합치면 `kind`를 보내지 않은 결과와 같습니다.
- 다른 사람의 카테고리나 없는 id를 `categoryIds`로 보내면 오류 없이 일치하는 항목이 없는 것으로 처리합니다.

### 월별 추이

`GET /api/summary/trend?month=YYYY-MM`은 통계 화면(월별 비교, 최근 6개월 추이)용입니다. `month`(마지막 예산 월)로 끝나는 `months`개 예산 월을 오래된 달부터 돌려줍니다.

| 쿼리                                                                            | 값               | 기본 | 설명                                                                 |
| ------------------------------------------------------------------------------- | ---------------- | ---- | -------------------------------------------------------------------- |
| `month`                                                                         | `YYYY-MM`        | 필수 | 마지막 예산 월                                                       |
| `months`                                                                        | 정수 2 ~ 12      | `6`  | 볼 개월 수. 범위 밖이거나 정수가 아니면(`1`, `13`, `6.5`, `abc`) 400 |
| `includeUpcoming`, `includeRecurringExpense`, `includeRecurringIncome`, `today` | 월별 요약과 같음 |      | 위 표와 같은 규칙과 400                                              |

- `month=2026-12&months=6` → `2026-07` ~ `2026-12`, `month=2026-02&months=6` → `2025-09` ~ `2026-02`.
- 각 달의 `period`, `incomeTotal`, `expenseTotal`, `balance`, `byCategory`는 같은 쿼리의 `GET /api/summary/monthly?month=그 달`과 **정확히 같습니다**(예산 시작일 기간, 반복 예정 항목, 수정·건너뛰기, 세 필터 모두 같은 코드). `byCategory` 모양과 순서도 같습니다. `byDate`는 없습니다.
- `budgetAmount`: 그 달에 적용되는 예산. `GET /api/budgets`의 `amount`와 같은 이월 규칙이고, 기록이 없거나 해제(`null`)했으면 `null`입니다.
- `stats`
  - `averageExpense`: 모든 달 `expenseTotal`의 평균(반올림 정수, 지출 0인 달 포함)
  - `maxExpenseMonth`, `minExpenseMonth`: 지출이 0보다 큰 달 중 최대/최소 `{ month, expenseTotal }`. 같으면 최근 달, 그런 달이 없으면 `null`
  - `budgetTrackedMonths`: `budgetAmount`가 `null`이 아닌 달 수
  - `budgetAchievedMonths`: 그중 `expenseTotal <= budgetAmount`인 달 수
- 달마다 쿼리하지 않습니다. 첫 달 기간 시작 ~ 마지막 달 기간 끝을 내역 `GROUP BY` 한 번, 반복 규칙·저장된 발생분·건너뛰기 각 한 번, 예산 두 번으로 읽어 메모리에서 달별로 나눕니다(`months`와 관계없이 쿼리 수가 같습니다).

```json
{
  "endMonth": "2026-12",
  "months": 6,
  "cycleStartDay": 1,
  "items": [
    {
      "month": "2026-07",
      "period": { "from": "2026-07-01", "to": "2026-07-31" },
      "incomeTotal": 3000000,
      "expenseTotal": 812000,
      "balance": 2188000,
      "budgetAmount": 800000,
      "byCategory": [
        {
          "type": "income",
          "categoryId": "uuid",
          "categoryName": "급여",
          "categoryColor": "teal",
          "total": 3000000
        },
        {
          "type": "expense",
          "categoryId": "uuid",
          "categoryName": "식비",
          "categoryColor": "coral",
          "total": 412000
        }
      ]
    }
  ],
  "stats": {
    "averageExpense": 640000,
    "maxExpenseMonth": { "month": "2026-07", "expenseTotal": 812000 },
    "minExpenseMonth": { "month": "2026-10", "expenseTotal": 420000 },
    "budgetTrackedMonths": 6,
    "budgetAchievedMonths": 4
  }
}
```

(`items`는 6개입니다. 예시는 첫 달만 보였습니다.)

## 반복 수입/지출

"매달 10일 +1,200,000 급여", "매달 21일 -43,000 인터넷"처럼 매달 같은 날 생기는 수입·지출을 규칙으로 저장합니다. 규칙을 만들면 매달 그 날짜에 내역이 있는 것처럼 `GET /api/transactions`와 `GET /api/summary/monthly`에 **자동으로** 나타납니다. 모든 API에 `Authorization: Bearer <accessToken>`이 필요하고(없으면 401), 본인의 규칙만 다룹니다. 없는 id와 남의 규칙은 똑같이 404입니다.

| 메서드 | 경로                                    | 성공                              | 실패                                                                                        |
| ------ | --------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------- |
| GET    | `/api/recurring`                        | 200 `{ rules, monthly...Total }`  |                                                                                             |
| POST   | `/api/recurring`                        | 201 `RecurringRule`               | 400 형식 오류, 내 카테고리가 아님·유형 불일치, 반복일 1 ~ 31 밖, 종료 월 < 시작 월          |
| PATCH  | `/api/recurring/:id`                    | 200 `RecurringRule`               | 400 (id가 UUID가 아님 포함), 404 없거나 남의 규칙                                           |
| DELETE | `/api/recurring/:id`                    | 204                               | 400 id가 UUID가 아님, 404                                                                   |
| PUT    | `/api/recurring/:id/occurrences/:month` | 200 `Transaction` (저장된 발생분) | 400 형식 오류, month가 규칙 기간 밖, date가 그 달 밖, 카테고리 불일치, 404 없거나 남의 규칙 |
| DELETE | `/api/recurring/:id/occurrences/:month` | 204 (이미 건너뛰었어도 204)       | 400 형식 오류, month가 규칙 기간 밖, 404 없거나 남의 규칙                                   |

```json
{
  "id": "uuid",
  "type": "income",
  "categoryId": "uuid",
  "category": { "id": "uuid", "name": "급여", "color": "teal" },
  "amount": 1200000,
  "memo": "월급",
  "dayOfMonth": 10,
  "startMonth": "2026-12",
  "endMonth": null,
  "isActive": true
}
```

- `type`, `categoryId`, `amount`, `memo`: 거래 내역과 같은 규칙입니다(내 카테고리인지, type과 유형이 맞는지 검사 포함). PATCH에서 하나만 보내도 기존 값과 합쳐 검사합니다.
- `dayOfMonth`: 1 ~ 31 정수. 그 달에 없는 날이면 **말일로 당깁니다**(31 → 4월 30일, 2월 28일, 윤년 2월 29일).
- `startMonth`: 첫 달(`YYYY-MM`, 포함). 빼면 KST 이번 달입니다.
- `endMonth`: 마지막 달(`YYYY-MM`, 포함). 빼거나 `null`이면 끝없이 반복합니다. `startMonth`보다 빠르면 400입니다(DB CHECK 제약도 같습니다). PATCH에서 `null`을 보내면 끝을 없앱니다.
- `isActive`: `false`면 예정 항목을 만들지 않습니다(일시 중지). 이미 저장한 발생분은 그대로 보입니다.
- `GET /api/recurring`은 `{ "rules": [...], "monthlyIncomeTotal": 1200000, "monthlyExpenseTotal": 43000 }`입니다. `rules`는 반복일 오름차순(같은 날은 만든 순서)이고, 두 합계는 **활성 규칙**(`isActive: true`)의 금액을 type별로 더한 한 달 금액입니다(시작/종료 월은 따지지 않습니다).
- 규칙을 PATCH하면 아직 저장하지도 건너뛰지도 않은 **모든 달(지난 달 포함)**의 예정 항목이 바로 바뀝니다. 금액이 바뀌는 시점부터만 다르게 하려면 기존 규칙에 `endMonth`를 넣고 새 규칙을 만드세요.

### 예정 항목 (projection)

조회 범위(목록은 `month` 또는 `from`~`to`, 요약은 예산 시작일로 정한 `period`) 안에서, 활성 규칙마다 시작 월 ~ 종료 월(없으면 끝없음)의 각 달에 대해 (말일로 당긴) 날짜가 범위 안이고 그 달을 **저장(수정)하지도 건너뛰지도 않았으면** 예정 항목을 하나 만듭니다. 예정 항목은 DB에 저장되지 않고 조회할 때마다 계산합니다.

- 예산 시작일이 25면 2026-12 요약의 기간은 2026-11-25 ~ 2026-12-24이므로, 반복일 24는 12-24, 25는 11-25, 26은 11-26으로 들어갑니다.
- 거래 내역 응답의 모든 항목에 네 필드가 붙습니다.

| 필드              | 직접 만든 내역 | 예정 항목                        | 저장된 발생분 (PUT occurrences) |
| ----------------- | -------------- | -------------------------------- | ------------------------------- |
| `id`              | UUID           | `"recurring:<ruleId>:<YYYY-MM>"` | UUID                            |
| `isRecurring`     | `false`        | `true`                           | `true`                          |
| `recurringRuleId` | `null`         | 규칙 id                          | 규칙 id                         |
| `recurringMonth`  | `null`         | `"YYYY-MM"`                      | `"YYYY-MM"`                     |
| `isUpcoming`      | `false`        | 날짜가 `today`보다 뒤면 `true`   | `false`                         |

- `today`는 쿼리로 바꿀 수 있고(`today=2026-12-15`), 기본은 KST 오늘입니다. 오늘 날짜의 예정 항목은 `isUpcoming: false`입니다.
- `includeUpcoming=false`면 `isUpcoming: true`인 항목을 목록에서 빼고, 요약의 `incomeTotal`, `expenseTotal`, `balance`, `byCategory`, `byDate`에서도 뺍니다. 기본(`true`)은 모두 포함합니다. `true`/`false` 외의 값은 400입니다.
- 프론트의 "고정 지출 포함"/"고정 수입 포함" 토글은 `includeRecurringExpense`/`includeRecurringIncome`(기본 `true`)입니다. `false`면 그 유형의 반복 항목을 **날짜와 관계없이**(지난 날, 오늘, 예정 모두) 목록에서 빼고 요약의 모든 합계에서도 뺍니다. 예: today가 12-12일 때 `includeRecurringIncome=false`면 12-10 월급도 `incomeTotal`, `balance`, `byCategory`, `byDate`에서 빠집니다.
  - 예정 항목과 **저장된 발생분**(PUT occurrences로 수정해서 저장한 내역, `isRecurring: true`) 모두에 적용됩니다.
  - 규칙을 지워 일반 내역(`isRecurring: false`)이 된 발생분은 반복 항목이 아니므로 **빠지지 않습니다**. 판단 기준은 응답의 `isRecurring`과 같습니다.
  - `includeRecurringExpense=false`는 수입에, `includeRecurringIncome=false`는 지출에 영향이 없습니다. 둘 다 `false`면 일반 내역만 남습니다.
  - `includeUpcoming`, `includeRecurringExpense`, `includeRecurringIncome`은 AND로 겹칩니다(셋을 모두 통과한 항목만 남습니다). `true`/`false` 외의 값(`yes`, `1`, 빈 문자열 등)은 400입니다.
  - 요약 기간은 이 필터와 관계없이 예산 시작일로 정한 `period`입니다.
- 목록 정렬은 기존과 같이 날짜 내림차순, 같은 날짜는 생성 시각 내림차순입니다. 예정 항목은 규칙의 생성 시각을 쓰고, 마지막에 id로 순서를 고정합니다.
- 예정 항목 id(`recurring:...`)로 `PATCH`/`DELETE /api/transactions/:id`를 부르면 400과 함께 occurrences API를 쓰라는 메시지를 돌려줍니다. 예정 항목은 아래의 PUT/DELETE occurrences로 수정하거나 건너뛰세요.
- 규칙을 지우면 수정해서 저장한 발생분은 **일반 내역으로 남고**(`recurringRuleId`가 DB에서 `null`이 되며 응답은 `isRecurring: false`, `recurringMonth: null`), 예정 항목과 건너뛰기 기록은 사라집니다.

### 한 달만 수정하거나 건너뛰기

- `PUT /api/recurring/:id/occurrences/:month`: 그 달 발생분을 **실제 내역으로 저장**합니다(없으면 생성, 있으면 수정. 규칙과 달마다 하나). 그 달을 건너뛴 기록이 있으면 지웁니다. 본문은 모두 선택입니다.

  ```json
  { "amount": 1500000, "memo": "보너스 포함", "date": "2026-11-11", "categoryId": "uuid" }
  ```

  - 뺀 필드는 이미 저장한 발생분이 있으면 그 값, 없으면 규칙의 값(`date`는 그 달의 반복일)을 씁니다. `{}`를 보내면 규칙 값 그대로 저장합니다.
  - `type`은 규칙을 따르므로 받지 않습니다(보내면 400). `categoryId`는 규칙의 type과 같은 유형의 내 카테고리여야 합니다.
  - `date`는 `:month` 안의 날짜여야 합니다(아니면 400). 날짜를 옮겨도 그 달 발생분으로 취급하므로 예정 항목이 다시 생기지 않습니다.
  - `:month`가 규칙의 시작 월 ~ 종료 월 밖이면 **400**입니다(규칙이 없거나 남의 규칙이면 404).
  - 저장된 발생분은 일반 내역처럼 `PATCH /api/transactions/:id`로도 고칠 수 있습니다.

- `DELETE /api/recurring/:id/occurrences/:month`: 그 달을 **건너뜁니다**. 저장해 둔 발생분이 있으면 지웁니다. 여러 번 불러도 204입니다. 건너뛴 달도 PUT으로 다시 저장할 수 있습니다.
- 저장된 발생분을 `DELETE /api/transactions/:id`로 지우면 그 달은 건너뛴 것으로 기록되어 예정 항목으로 되살아나지 않습니다.

## 무이자 할부

"노트북 1,200,000원 12개월 무이자"처럼 총액을 매달 나눠 내는 지출을 저장합니다. 할부를 만들면 **회차마다 실제 지출 내역**(`transactions`)이 함께 생기므로 거래 내역, 월별 요약, 월별 추이, 예산에 그대로 들어갑니다. 모든 API에 `Authorization: Bearer <accessToken>`이 필요하고(없으면 401), 본인의 할부만 다룹니다. 없는 id와 남의 할부는 똑같이 404입니다.

| 메서드 | 경로                           | 성공                        | 실패                                                                                    |
| ------ | ------------------------------ | --------------------------- | --------------------------------------------------------------------------------------- |
| GET    | `/api/installments`            | 200 목록 (아래)             | 400 today 형식 오류                                                                     |
| POST   | `/api/installments`            | 201 `InstallmentPlan`       | 400 형식 오류, 지출이 아닌 카테고리, 개월 수 2 ~ 36 밖, 총액 < 개월 수                  |
| POST   | `/api/installments/:id/prepay` | 200 `{ plan, transaction }` | 400 (id가 UUID가 아님 포함), 남은 회차 없음, count > 남은 회차 수, 404 없거나 남의 할부 |
| DELETE | `/api/installments/:id`        | 204                         | 400 id가 UUID가 아님, 404 없거나 남의 할부                                              |

### 만들기

```json
{
  "categoryId": "uuid",
  "totalAmount": 1200000,
  "totalMonths": 12,
  "startDate": "2026-12-10",
  "memo": "노트북"
}
```

- `categoryId`: 내 **지출** 카테고리 id만 받습니다(수입 카테고리면 400). 응답에는 `categoryId`와 `category: { id, name, color }`가 들어갑니다.
- `totalMonths`: 2 ~ 36 정수. `totalAmount`: 1 ~ 1,000,000,000 정수이고 `totalMonths` 이상이어야 합니다(회차마다 1원 이상). 둘 다 DB CHECK 제약도 같습니다.
- `startDate`: 1회차 날짜 `YYYY-MM-DD`. 다음 회차는 매달 같은 날이고, 그 달에 없는 날이면 **말일로 당깁니다**(01-31 → 02-28 → 03-31).
- `memo`: 선택, 최대 200자. 회차 내역의 메모에도 그대로 들어갑니다.
- 회차 금액은 `floor(totalAmount / totalMonths)`이고 **나머지는 1회차에 더합니다**(100,000원 3개월 → 33,334 / 33,333 / 33,333).
- 계획 1개와 회차 내역 `totalMonths`개를 한 DB 트랜잭션으로 만듭니다.

### 거래 내역과 요약에서

회차 내역은 반복 항목이 아닙니다(`isRecurring: false`). 그래서 `includeRecurringExpense=false`(고정 지출 제외)여도 **항상** 목록, `GET /api/summary/monthly`, `GET /api/summary/trend`의 지출에 들어갑니다. 거래 내역 응답에는 아래 필드가 붙습니다.

| 필드                     | 일반 내역, 반복 항목 | 할부 회차 내역                                     |
| ------------------------ | -------------------- | -------------------------------------------------- |
| `installmentPlanId`      | `null`               | 할부 계획 id                                       |
| `installmentIndex`       | `null`               | 회차 (1 ~ 36). 선결제로 합친 내역이면 첫 회차      |
| `installmentEndIndex`    | `null`               | 선결제로 합친 내역의 마지막 회차. 한 회차면 `null` |
| `installmentTotalMonths` | `null`               | 계획의 총 개월 수                                  |
| `isPrepaid`              | `false`              | 선결제한 회차면 `true`                             |

- 회차 내역은 `PATCH /api/transactions/:id`로 금액, 날짜, 카테고리, 메모를 고칠 수 있습니다. `type`을 `income`으로 바꾸면 400입니다.
- `DELETE /api/transactions/:id`로 한 회차만 지울 수 있습니다. 계획과 다른 회차는 그대로 남습니다.

### 목록

`GET /api/installments?today=YYYY-MM-DD` (`today` 선택, 기본 KST 오늘)

```json
{
  "today": "2026-12-15",
  "summary": {
    "activeCount": 1,
    "completedCount": 0,
    "thisMonthTotal": 100000,
    "totalRemainingAmount": 1100000
  },
  "timeline": [
    { "month": "2026-12", "amount": 100000 },
    { "month": "2027-01", "amount": 100000 }
  ],
  "active": [
    {
      "id": "uuid",
      "categoryId": "uuid",
      "category": { "id": "uuid", "name": "쇼핑", "color": "amber" },
      "memo": "노트북",
      "totalAmount": 1200000,
      "totalMonths": 12,
      "startDate": "2026-12-10",
      "endDate": "2027-11-10",
      "status": "active",
      "settledAt": null,
      "paidCount": 1,
      "paidAmount": 100000,
      "remainingCount": 11,
      "remainingAmount": 1100000,
      "nextPayment": { "id": "uuid", "index": 2, "date": "2027-01-10", "amount": 100000 },
      "unpaidInstallments": [{ "id": "uuid", "index": 2, "date": "2027-01-10", "amount": 100000 }]
    }
  ],
  "completed": []
}
```

(`timeline`은 6개월, `unpaidInstallments`는 남은 회차 전부입니다. 예시는 줄였습니다.)

- **낸 회차**: 날짜가 `today` 이전(포함)이거나 `isPrepaid: true`인 내역. **남은 회차**: 날짜가 `today` 뒤이고 선결제하지 않은 내역.
- `paidCount`/`remainingCount`: 내역마다 덮는 회차 수(`(installmentEndIndex ?? installmentIndex) - installmentIndex + 1`)를 더합니다. `paidAmount`/`remainingAmount`는 금액 합계입니다.
- `status`: `settled`(선결제로 완납, `settledAt` 있음) \| `matured`(남은 회차 없이 만기) \| `active`(남은 회차 있음).
- `nextPayment`: 가장 이른 남은 회차(없으면 `null`). `unpaidInstallments`: 남은 회차 전부(회차 오름차순, 선결제 범위 미리보기용).
- `endDate`: 연결된 내역 중 가장 늦은 날짜(내역이 없으면 `null`).
- `active`는 다음 결제일 오름차순, `completed`(`matured` + `settled`)는 `endDate` 내림차순입니다.
- `summary.thisMonthTotal`: `today`가 속한 달의 할부 회차 내역 합계. `summary.totalRemainingAmount`: `active` 계획의 `remainingAmount` 합계.
- `timeline`: `today`가 속한 달부터 6개월, 달마다 할부 회차 내역 합계.

### 선결제

`POST /api/installments/:id/prepay`

```json
{ "count": 3, "date": "2026-12-16", "today": "2026-12-15" }
```

- 남은 회차 중 **앞에서부터** `count`개(1 이상 정수)를 `date`(기본 `today`)에 한 번에 냅니다. `today`는 기본 KST 오늘입니다.
- `count`가 1이면 그 회차 내역의 날짜를 `date`로 바꾸고 `isPrepaid: true`로 표시합니다.
- `count`가 2 이상이면 첫 회차 내역에 금액을 합치고(`installmentIndex` ~ `installmentEndIndex`), 나머지 회차 내역은 지웁니다.
- 남은 회차가 없으면 400, `count`가 남은 회차 수보다 크면 400입니다.
- 남은 회차를 모두 내면 계획에 `settledAt`이 기록되고 `status`가 `settled`가 됩니다.
- 응답은 `{ "plan": <선결제 뒤 계획 요약>, "transaction": <선결제 내역> }`입니다.

### 삭제

`DELETE /api/installments/:id`는 계획과 **모든 회차 내역**(이미 낸 회차 포함)을 함께 지웁니다(DB `ON DELETE CASCADE`).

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
