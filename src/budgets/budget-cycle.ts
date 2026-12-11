import { UnauthorizedException } from '@nestjs/common';
import { INVALID_ACCESS_MESSAGE } from '../auth/auth.service';
import { PrismaService } from '../prisma/prisma.service';

/**
 * 사용자의 예산 시작일(1 ~ 28).
 * 토큰은 유효하지만 사용자가 지워졌으면 /api/auth/me와 같이 401입니다.
 */
export async function findBudgetCycleStartDay(
  prisma: PrismaService,
  userId: string,
): Promise<number> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { budgetCycleStartDay: true },
  });
  if (!user) {
    throw new UnauthorizedException(INVALID_ACCESS_MESSAGE);
  }
  return user.budgetCycleStartDay;
}
