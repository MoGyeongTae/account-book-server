-- CreateTable
-- 무이자 할부 계획. 회차마다 실제 지출 내역(transactions)을 만들어 두므로 합계, 예산, 통계에 항상 들어갑니다.
CREATE TABLE "installment_plans" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category" "transaction_category" NOT NULL,
    "total_amount" INTEGER NOT NULL,
    "total_months" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "memo" VARCHAR(200) NOT NULL DEFAULT '',
    "settled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "installment_plans_pkey" PRIMARY KEY ("id"),
    -- 서버 검증과 같은 규칙을 DB에서도 지킵니다. Prisma 스키마로는 표현할 수 없어 직접 추가했습니다.
    CONSTRAINT "installment_plans_total_amount_range" CHECK ("total_amount" BETWEEN 1 AND 1000000000),
    CONSTRAINT "installment_plans_total_months_range" CHECK ("total_months" BETWEEN 2 AND 36)
);

-- AlterTable
-- 할부 회차 내역을 표시합니다. 기존 내역은 모두 NULL(일반 내역), is_prepaid는 false입니다.
ALTER TABLE "transactions" ADD COLUMN     "installment_end_index" INTEGER,
ADD COLUMN     "installment_index" INTEGER,
ADD COLUMN     "installment_plan_id" UUID,
ADD COLUMN     "is_prepaid" BOOLEAN NOT NULL DEFAULT false;

-- 서버 검증과 같은 규칙을 DB에서도 지킵니다. Prisma 스키마로는 표현할 수 없어 직접 추가했습니다.
-- 할부 계획에 연결된 내역만 회차를 가집니다.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_installment_pair" CHECK (("installment_plan_id" IS NULL) = ("installment_index" IS NULL));
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_installment_index_range" CHECK ("installment_index" IS NULL OR ("installment_index" >= 1 AND "installment_index" <= 36));
-- 선결제로 여러 회차를 합친 내역만 마지막 회차를 가집니다(첫 회차 이상, 36 이하).
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_installment_end_index_range" CHECK ("installment_end_index" IS NULL OR ("installment_index" IS NOT NULL AND "installment_end_index" >= "installment_index" AND "installment_end_index" <= 36));
-- 한 내역이 반복 규칙 발생분이면서 할부 회차일 수는 없습니다.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recurring_installment_exclusive" CHECK (NOT ("recurring_rule_id" IS NOT NULL AND "installment_plan_id" IS NOT NULL));
-- 선결제 표시는 할부 회차에만 붙습니다.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_prepaid_requires_installment" CHECK ("is_prepaid" = false OR "installment_plan_id" IS NOT NULL);

-- CreateIndex
CREATE INDEX "installment_plans_user_id_idx" ON "installment_plans"("user_id");

-- CreateIndex
CREATE INDEX "transactions_installment_plan_id_idx" ON "transactions"("installment_plan_id");

-- AddForeignKey
-- 계획을 지우면 회차 내역도 함께 지웁니다.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_installment_plan_id_fkey" FOREIGN KEY ("installment_plan_id") REFERENCES "installment_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 다른 테이블과 같은 이유로 RLS를 켜고 정책을 두지 않습니다.
-- Supabase Data API(anon/authenticated 키)로는 읽기·쓰기가 막히고, 서버(Prisma, 테이블 소유자)는 영향을 받지 않습니다.
ALTER TABLE "installment_plans" ENABLE ROW LEVEL SECURITY;
