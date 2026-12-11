-- AlterTable
-- 반복 규칙의 한 달 발생분을 수정해서 저장한 내역을 표시합니다. 기존 내역은 둘 다 NULL입니다.
ALTER TABLE "transactions" ADD COLUMN     "recurring_month" VARCHAR(7),
ADD COLUMN     "recurring_rule_id" UUID;

-- 서버 검증과 같은 규칙을 DB에서도 지킵니다. Prisma 스키마로는 표현할 수 없어 직접 추가했습니다.
-- 규칙을 지우면 recurring_rule_id만 NULL이 되므로(ON DELETE SET NULL) recurring_month만 남는 것은 허용합니다.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recurring_month_format" CHECK ("recurring_month" IS NULL OR "recurring_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recurring_pair" CHECK ("recurring_rule_id" IS NULL OR "recurring_month" IS NOT NULL);

-- CreateTable
CREATE TABLE "recurring_rules" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "transaction_type" NOT NULL,
    "category" "transaction_category" NOT NULL,
    "amount" INTEGER NOT NULL,
    "memo" VARCHAR(200) NOT NULL DEFAULT '',
    "day_of_month" INTEGER NOT NULL,
    "start_month" VARCHAR(7) NOT NULL,
    "end_month" VARCHAR(7),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recurring_rules_pkey" PRIMARY KEY ("id"),
    -- 서버 검증과 같은 규칙을 DB에서도 지킵니다. Prisma 스키마로는 표현할 수 없어 직접 추가했습니다.
    CONSTRAINT "recurring_rules_amount_range" CHECK ("amount" BETWEEN 1 AND 1000000000),
    CONSTRAINT "recurring_rules_day_of_month_range" CHECK ("day_of_month" BETWEEN 1 AND 31),
    -- 문자열 비교(start_month <= 'YYYY-MM')로 기간을 찾으므로 형식을 고정합니다.
    CONSTRAINT "recurring_rules_start_month_format" CHECK ("start_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT "recurring_rules_end_month_format" CHECK ("end_month" IS NULL OR "end_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    CONSTRAINT "recurring_rules_month_order" CHECK ("end_month" IS NULL OR "end_month" >= "start_month")
);

-- CreateTable
CREATE TABLE "recurring_skips" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recurring_skips_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "recurring_skips_month_format" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

-- CreateIndex
CREATE INDEX "recurring_rules_user_id_idx" ON "recurring_rules"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_skips_rule_id_month_key" ON "recurring_skips"("rule_id", "month");

-- CreateIndex
-- 규칙 하나의 한 달 발생분은 내역 하나만 가집니다. 규칙을 지워 recurring_rule_id가 NULL이 되면 겹쳐도 됩니다.
CREATE UNIQUE INDEX "transactions_recurring_rule_id_recurring_month_key" ON "transactions"("recurring_rule_id", "recurring_month");

-- AddForeignKey
-- 규칙을 지워도 수정해서 저장한 내역은 일반 내역으로 남깁니다.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recurring_rule_id_fkey" FOREIGN KEY ("recurring_rule_id") REFERENCES "recurring_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_skips" ADD CONSTRAINT "recurring_skips_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "recurring_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 다른 테이블과 같은 이유로 RLS를 켜고 정책을 두지 않습니다.
-- Supabase Data API(anon/authenticated 키)로는 읽기·쓰기가 막히고, 서버(Prisma, 테이블 소유자)는 영향을 받지 않습니다.
ALTER TABLE "recurring_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recurring_skips" ENABLE ROW LEVEL SECURITY;
