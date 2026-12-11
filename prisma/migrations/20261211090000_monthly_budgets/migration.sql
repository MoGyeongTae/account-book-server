-- CreateTable
CREATE TABLE "monthly_budgets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "amount" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "monthly_budgets_pkey" PRIMARY KEY ("id"),
    -- 서버 검증과 같은 규칙을 DB에서도 지킵니다. Prisma 스키마로는 표현할 수 없어 직접 추가했습니다.
    -- amount가 null이면 그 달부터 예산을 해제한 기록입니다.
    CONSTRAINT "monthly_budgets_amount_range" CHECK ("amount" IS NULL OR "amount" BETWEEN 1 AND 1000000000),
    -- 문자열 비교(month <= 'YYYY-MM')로 이월 기록을 찾으므로 형식을 고정합니다.
    CONSTRAINT "monthly_budgets_month_format" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

-- CreateIndex
CREATE UNIQUE INDEX "monthly_budgets_user_id_month_key" ON "monthly_budgets"("user_id", "month");

-- AddForeignKey
ALTER TABLE "monthly_budgets" ADD CONSTRAINT "monthly_budgets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- users, refresh_tokens, transactions와 같은 이유로 RLS를 켜고 정책을 두지 않습니다.
-- Supabase Data API(anon/authenticated 키)로는 읽기·쓰기가 막히고, 서버(Prisma, 테이블 소유자)는 영향을 받지 않습니다.
ALTER TABLE "monthly_budgets" ENABLE ROW LEVEL SECURITY;
