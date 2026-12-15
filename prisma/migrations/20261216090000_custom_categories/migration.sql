-- 사용자별 커스텀 카테고리.
-- 고정 enum(transaction_category)을 사용자별 categories 테이블로 바꿉니다. 기존 데이터는 잃지 않고 옮깁니다:
--   1) categories 테이블, 제약, 인덱스, RLS
--   2) 기존 사용자 모두에게 기본 카테고리 10개
--   3) transactions, recurring_rules, installment_plans에 category_id 추가
--   4) 기존 enum 값 → 같은 사용자의 매핑된 기본 카테고리 id로 일괄 UPDATE (하나라도 못 옮기면 중단)
--   5) category_id NOT NULL + FK(ON DELETE RESTRICT) + 인덱스
--   6) 옛 category 컬럼 3개와 transaction_category enum 삭제

-- ── 1) categories ──
-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "transaction_type" NOT NULL,
    "name" VARCHAR(12) NOT NULL,
    "color" VARCHAR(20) NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id"),
    -- 서버 검증과 같은 규칙을 DB에서도 지킵니다. Prisma 스키마로는 표현할 수 없어 직접 추가했습니다.
    -- 서버는 앞뒤 공백을 지운 이름을 저장합니다.
    CONSTRAINT "categories_name_length" CHECK (char_length(trim("name")) BETWEEN 1 AND 12),
    -- 색상 프리셋 키. src/categories/categories.constants.ts의 CATEGORY_COLORS와 같아야 합니다.
    CONSTRAINT "categories_color_preset" CHECK ("color" IN ('coral', 'amber', 'steel', 'sage', 'plum', 'rose', 'ochre', 'indigo', 'teal', 'slate')),
    CONSTRAINT "categories_sort_order_nonnegative" CHECK ("sort_order" >= 0)
);

-- CreateIndex
CREATE INDEX "categories_user_id_type_idx" ON "categories"("user_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "categories_user_id_type_name_key" ON "categories"("user_id", "type", "name");

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 다른 테이블과 같은 이유로 RLS를 켜고 정책을 두지 않습니다.
-- Supabase Data API(anon/authenticated 키)로는 읽기·쓰기가 막히고, 서버(Prisma, 테이블 소유자)는 영향을 받지 않습니다.
ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;

-- ── 2) 기존 사용자에게 기본 카테고리 10개 ──
-- 옛 enum 코드 → 기본 카테고리. 신규 가입 시드(DEFAULT_CATEGORIES)와 같은 이름·색·순서입니다. 이 마이그레이션 안에서만 씁니다.
CREATE TEMPORARY TABLE "_category_code_map" (
    "code" TEXT PRIMARY KEY,
    "type" "transaction_type" NOT NULL,
    "name" VARCHAR(12) NOT NULL,
    "color" VARCHAR(20) NOT NULL,
    "sort_order" INTEGER NOT NULL
);
INSERT INTO "_category_code_map" ("code", "type", "name", "color", "sort_order") VALUES
    ('FOOD',         'expense', '식비',   'coral',  0),
    ('TRANSPORT',    'expense', '교통',   'steel',  1),
    ('SHOPPING',     'expense', '쇼핑',   'amber',  2),
    ('SUBSCRIPTION', 'expense', '구독',   'plum',   3),
    ('MEDICAL',      'expense', '의료',   'sage',   4),
    ('SALARY',       'income',  '급여',   'teal',   0),
    ('SIDE_INCOME',  'income',  '부수입', 'sage',   1),
    ('INTEREST',     'income',  '이자',   'steel',  2),
    ('ALLOWANCE',    'income',  '용돈',   'amber',  3),
    ('REFUND',       'income',  '환급',   'indigo', 4);

-- enum 값이 모두 매핑에 있는지 먼저 확인합니다. 빠진 값이 있으면 데이터를 잃지 않도록 여기서 멈춥니다.
DO $$
DECLARE
    missing TEXT;
BEGIN
    SELECT string_agg(e.enumlabel, ', ') INTO missing
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'transaction_category'
      AND e.enumlabel NOT IN (SELECT "code" FROM "_category_code_map");
    IF missing IS NOT NULL THEN
        RAISE EXCEPTION 'transaction_category 값 중 매핑이 없는 값이 있습니다: %', missing;
    END IF;
END $$;

INSERT INTO "categories" ("id", "user_id", "type", "name", "color", "sort_order", "created_at", "updated_at")
SELECT gen_random_uuid(), u."id", m."type", m."name", m."color", m."sort_order", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "users" u
CROSS JOIN "_category_code_map" m;

-- ── 3) category_id 컬럼 (값을 채운 뒤 NOT NULL로 바꿉니다) ──
-- AlterTable
ALTER TABLE "transactions" ADD COLUMN "category_id" UUID;

-- AlterTable
ALTER TABLE "recurring_rules" ADD COLUMN "category_id" UUID;

-- AlterTable
ALTER TABLE "installment_plans" ADD COLUMN "category_id" UUID;

-- ── 4) 옛 enum 값 → 같은 사용자의 기본 카테고리 id ──
UPDATE "transactions" AS r
SET "category_id" = c."id"
FROM "_category_code_map" m
JOIN "categories" c ON c."type" = m."type" AND c."name" = m."name"
WHERE m."code" = r."category"::TEXT
  AND c."user_id" = r."user_id";

UPDATE "recurring_rules" AS r
SET "category_id" = c."id"
FROM "_category_code_map" m
JOIN "categories" c ON c."type" = m."type" AND c."name" = m."name"
WHERE m."code" = r."category"::TEXT
  AND c."user_id" = r."user_id";

UPDATE "installment_plans" AS r
SET "category_id" = c."id"
FROM "_category_code_map" m
JOIN "categories" c ON c."type" = m."type" AND c."name" = m."name"
WHERE m."code" = r."category"::TEXT
  AND c."user_id" = r."user_id";

-- 하나라도 옮기지 못했으면 옛 컬럼을 지우기 전에 멈춥니다(마이그레이션 전체가 롤백됩니다).
DO $$
DECLARE
    unmapped BIGINT;
BEGIN
    SELECT
        (SELECT count(*) FROM "transactions" WHERE "category_id" IS NULL) +
        (SELECT count(*) FROM "recurring_rules" WHERE "category_id" IS NULL) +
        (SELECT count(*) FROM "installment_plans" WHERE "category_id" IS NULL)
    INTO unmapped;
    IF unmapped > 0 THEN
        RAISE EXCEPTION '카테고리를 옮기지 못한 행이 % 건 있습니다.', unmapped;
    END IF;
END $$;

DROP TABLE "_category_code_map";

-- ── 5) NOT NULL, FK, 인덱스 ──
ALTER TABLE "transactions" ALTER COLUMN "category_id" SET NOT NULL;
ALTER TABLE "recurring_rules" ALTER COLUMN "category_id" SET NOT NULL;
ALTER TABLE "installment_plans" ALTER COLUMN "category_id" SET NOT NULL;

-- CreateIndex
CREATE INDEX "transactions_category_id_idx" ON "transactions"("category_id");

-- CreateIndex
CREATE INDEX "recurring_rules_category_id_idx" ON "recurring_rules"("category_id");

-- CreateIndex
CREATE INDEX "installment_plans_category_id_idx" ON "installment_plans"("category_id");

-- AddForeignKey
-- 쓰고 있는 카테고리는 지울 수 없습니다. 서버는 지우기 전에 같은 유형의 대체 카테고리로 옮깁니다.
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "installment_plans" ADD CONSTRAINT "installment_plans_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ── 6) 옛 컬럼과 enum 삭제 ──
-- AlterTable
ALTER TABLE "transactions" DROP COLUMN "category";

-- AlterTable
ALTER TABLE "recurring_rules" DROP COLUMN "category";

-- AlterTable
ALTER TABLE "installment_plans" DROP COLUMN "category";

-- DropEnum
DROP TYPE "transaction_category";
