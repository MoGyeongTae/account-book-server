# syntax=docker/dockerfile:1
#
# account-book-server 운영 이미지 (멀티스테이지)
#   builder : 전체 의존성 설치 → prisma generate → nest build
#   runner  : 운영 의존성 + 생성된 Prisma client + dist/만 담은 작은 이미지 (non-root)
#
# 마이그레이션은 컨테이너 시작 시 자동으로 돌리지 않습니다.
# deploy/README.md의 "마이그레이션" 단계처럼 builder 스테이지로 따로 실행하세요.

ARG NODE_VERSION=24

# ─────────────────────────────── builder ───────────────────────────────
FROM node:${NODE_VERSION}-alpine AS builder

# Prisma 엔진이 OpenSSL을 찾아 알맞은 바이너리(linux-musl-openssl-3.0.x)를 고르게 합니다.
RUN apk add --no-cache openssl

WORKDIR /app

# 의존성 레이어 캐시: package*.json과 스키마만 먼저 복사합니다.
# (postinstall의 prisma generate가 prisma/schema.prisma를 읽습니다.)
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npx prisma generate && npm run build

# ─────────────────────────────── runner ────────────────────────────────
FROM node:${NODE_VERSION}-alpine AS runner

RUN apk add --no-cache openssl

ENV NODE_ENV=production \
    PORT=4000

WORKDIR /app

# 운영 의존성만 설치합니다. postinstall(prisma generate)은 prisma CLI(devDependency)가
# 없어 실패하므로 스크립트를 건너뛰고, 생성된 client는 builder에서 복사합니다.
# argon2는 musl용 prebuild 바이너리를 그대로 씁니다.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/dist ./dist

RUN chown -R node:node /app
USER node

EXPOSE 4000

# /api/health는 DB까지 확인합니다(DB 연결 실패 시 503 → unhealthy).
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/main.js"]
