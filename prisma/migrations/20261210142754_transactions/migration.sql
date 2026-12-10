-- CreateEnum
CREATE TYPE "transaction_type" AS ENUM ('income', 'expense');

-- CreateEnum
CREATE TYPE "transaction_category" AS ENUM ('SALARY', 'SIDE_INCOME', 'INTEREST', 'ALLOWANCE', 'REFUND', 'FOOD', 'TRANSPORT', 'SHOPPING', 'SUBSCRIPTION', 'MEDICAL');

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "transaction_type" NOT NULL,
    "date" DATE NOT NULL,
    "category" "transaction_category" NOT NULL,
    "amount" INTEGER NOT NULL,
    "memo" VARCHAR(200) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id"),
    -- 서버 검증(1 ~ 1,000,000,000)과 같은 범위를 DB에서도 지킵니다. Prisma 스키마로는 표현할 수 없어 직접 추가했습니다.
    CONSTRAINT "transactions_amount_range" CHECK ("amount" BETWEEN 1 AND 1000000000)
);

-- CreateIndex
CREATE INDEX "transactions_user_id_date_idx" ON "transactions"("user_id", "date");

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- users, refresh_tokens와 같은 이유로 RLS를 켜고 정책을 두지 않습니다.
-- Supabase Data API(anon/authenticated 키)로는 읽기·쓰기가 막히고, 서버(Prisma, 테이블 소유자)는 영향을 받지 않습니다.
ALTER TABLE "transactions" ENABLE ROW LEVEL SECURITY;
