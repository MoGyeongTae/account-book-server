import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Category, Prisma, TransactionType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CATEGORY_COLORS,
  CATEGORY_COUNT_MAX,
  CATEGORY_COUNT_MIN,
  CATEGORY_MESSAGES,
  pickUnusedColor,
} from './categories.constants';
import { CategoriesResponseDto, CategoryResponseDto } from './dto/categories-response.dto';
import { CreateCategoryDto } from './dto/create-category.dto';
import { ReorderCategoriesDto } from './dto/reorder-categories.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

/** 유형 안의 표시 순서. 마지막에 id로 순서를 고정합니다. */
const CATEGORY_ORDER: Prisma.CategoryOrderByWithRelationInput[] = [
  { sortOrder: 'asc' },
  { createdAt: 'asc' },
  { id: 'asc' },
];

const USAGE_INCLUDE = {
  _count: { select: { transactions: true, recurringRules: true, installmentPlans: true } },
} as const satisfies Prisma.CategoryInclude;

type CategoryWithUsage = Prisma.CategoryGetPayload<{ include: typeof USAGE_INCLUDE }>;

export function toCategoryResponse(category: CategoryWithUsage): CategoryResponseDto {
  const { transactions, recurringRules, installmentPlans } = category._count;
  return {
    id: category.id,
    type: category.type,
    name: category.name,
    color: category.color,
    sortOrder: category.sortOrder,
    usageCount: {
      transactions,
      recurringRules,
      installments: installmentPlans,
      total: transactions + recurringRules + installmentPlans,
    },
  };
}

/** Prisma 에러 코드가 code인지 (P2002: unique 위반, P2003: FK 위반, P2025: 레코드 없음) */
function isPrismaError(error: unknown, code: string): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

/** 같은 유형 안에서 이름이 겹치면 409로 바꿉니다. */
function rethrowDuplicateName(error: unknown): never {
  if (isPrismaError(error, 'P2002')) {
    throw new ConflictException(CATEGORY_MESSAGES.duplicateName);
  }
  throw error;
}

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<CategoriesResponseDto> {
    const categories = await this.prisma.category.findMany({
      where: { userId },
      include: USAGE_INCLUDE,
      orderBy: CATEGORY_ORDER,
    });
    const items = categories.map(toCategoryResponse);
    return {
      income: items.filter((item) => item.type === TransactionType.income),
      expense: items.filter((item) => item.type === TransactionType.expense),
      limits: { min: CATEGORY_COUNT_MIN, max: CATEGORY_COUNT_MAX },
      colorPresets: [...CATEGORY_COLORS],
    };
  }

  /** 개수 제한을 지키도록 같은 사용자의 카테고리 변경은 사용자 행 잠금으로 한 번에 하나씩 처리합니다. */
  async create(userId: string, dto: CreateCategoryDto): Promise<CategoryResponseDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockUser(tx, userId);
        const siblings = await tx.category.findMany({
          where: { userId, type: dto.type },
          select: { color: true, sortOrder: true },
        });
        if (siblings.length >= CATEGORY_COUNT_MAX) {
          throw new BadRequestException(CATEGORY_MESSAGES.maxCount);
        }
        const sortOrder = Math.max(-1, ...siblings.map((sibling) => sibling.sortOrder)) + 1;
        const category = await tx.category.create({
          data: {
            userId,
            type: dto.type,
            name: dto.name,
            color: dto.color ?? pickUnusedColor(siblings.map((sibling) => sibling.color)),
            sortOrder,
          },
          include: USAGE_INCLUDE,
        });
        return toCategoryResponse(category);
      });
    } catch (error) {
      rethrowDuplicateName(error);
    }
  }

  /** 이름, 색만 바꿉니다. 다른 사람의 카테고리나 없는 id는 404입니다. */
  async update(userId: string, id: string, dto: UpdateCategoryDto): Promise<CategoryResponseDto> {
    await this.findOwned(this.prisma, userId, id);
    try {
      const category = await this.prisma.category.update({
        where: { id, userId },
        data: { name: dto.name, color: dto.color },
        include: USAGE_INCLUDE,
      });
      return toCategoryResponse(category);
    } catch (error) {
      if (isPrismaError(error, 'P2025')) {
        throw new NotFoundException(CATEGORY_MESSAGES.notFound);
      }
      rethrowDuplicateName(error);
    }
  }

  /** orderedIds 순서대로 sortOrder를 0부터 다시 매기고 전체 목록을 돌려줍니다. */
  async reorder(userId: string, dto: ReorderCategoriesDto): Promise<CategoriesResponseDto> {
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const current = await tx.category.findMany({
        where: { userId, type: dto.type },
        select: { id: true },
      });
      const currentIds = new Set(current.map((category) => category.id));
      const requested = dto.orderedIds.map((id) => id.toLowerCase());
      const sameSet =
        requested.length === currentIds.size &&
        new Set(requested).size === requested.length &&
        requested.every((id) => currentIds.has(id));
      if (!sameSet) {
        throw new BadRequestException(CATEGORY_MESSAGES.orderedIdsMismatch);
      }
      for (const [sortOrder, id] of requested.entries()) {
        await tx.category.update({ where: { id }, data: { sortOrder } });
      }
    });
    return this.list(userId);
  }

  /**
   * 카테고리를 지웁니다. 다른 사람의 카테고리나 없는 id는 404입니다.
   * - 그 유형의 마지막 카테고리면 400
   * - 쓰는 거래·반복·할부가 있으면 replacementCategoryId(같은 유형의 다른 내 카테고리)가 필요하고,
   *   한 DB 트랜잭션 안에서 모두 그 카테고리로 옮긴 뒤 지웁니다.
   */
  async remove(userId: string, id: string, replacementCategoryId?: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await lockUser(tx, userId);
        const target = await this.findOwned(tx, userId, id);

        const siblingCount = await tx.category.count({ where: { userId, type: target.type } });
        if (siblingCount <= CATEGORY_COUNT_MIN) {
          throw new BadRequestException(CATEGORY_MESSAGES.lastOne);
        }

        if (replacementCategoryId !== undefined) {
          const replacement = await tx.category.findFirst({
            where: { id: replacementCategoryId, userId },
            select: { id: true, type: true },
          });
          if (!replacement || replacement.id === target.id || replacement.type !== target.type) {
            throw new BadRequestException(CATEGORY_MESSAGES.replacementInvalid);
          }
          const moveTo = { categoryId: replacement.id };
          const where = { userId, categoryId: target.id };
          await tx.transaction.updateMany({ where, data: moveTo });
          await tx.recurringRule.updateMany({ where, data: moveTo });
          await tx.installmentPlan.updateMany({ where, data: moveTo });
        } else {
          const where = { categoryId: target.id };
          const [transactions, recurringRules, installmentPlans] = await Promise.all([
            tx.transaction.count({ where }),
            tx.recurringRule.count({ where }),
            tx.installmentPlan.count({ where }),
          ]);
          if (transactions + recurringRules + installmentPlans > 0) {
            throw new BadRequestException(CATEGORY_MESSAGES.replacementRequired);
          }
        }

        await tx.category.delete({ where: { id: target.id } });
      });
    } catch (error) {
      // 옮긴 뒤 지우기 전에 다른 요청이 이 카테고리로 항목을 만들면 FK(ON DELETE RESTRICT)에 걸립니다.
      if (isPrismaError(error, 'P2003')) {
        throw new ConflictException(CATEGORY_MESSAGES.inUseConflict);
      }
      throw error;
    }
  }

  private async findOwned(
    prisma: Prisma.TransactionClient,
    userId: string,
    id: string,
  ): Promise<Category> {
    const category = await prisma.category.findFirst({ where: { id, userId } });
    if (!category) {
      throw new NotFoundException(CATEGORY_MESSAGES.notFound);
    }
    return category;
  }
}

/**
 * 같은 사용자의 카테고리 생성·순서 변경·삭제를 한 번에 하나씩 처리하도록 사용자 행을 잠급니다.
 * FOR NO KEY UPDATE는 다른 테이블의 FK 확인(KEY SHARE)은 막지 않습니다.
 */
async function lockUser(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
}
