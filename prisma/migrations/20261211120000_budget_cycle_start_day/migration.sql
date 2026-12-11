-- AlterTable
-- 기존 사용자는 DEFAULT로 1(매월 1일 시작)이 됩니다.
ALTER TABLE "users" ADD COLUMN "budget_cycle_start_day" INTEGER NOT NULL DEFAULT 1;

-- 서버 검증과 같은 규칙을 DB에서도 지킵니다. Prisma 스키마로는 표현할 수 없어 직접 추가했습니다.
-- 29일 이후는 달마다 없는 날이 생기므로 받지 않습니다.
ALTER TABLE "users" ADD CONSTRAINT "users_budget_cycle_start_day_range" CHECK ("budget_cycle_start_day" BETWEEN 1 AND 28);
