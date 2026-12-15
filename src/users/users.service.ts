import { Injectable } from '@nestjs/common';
import { User } from '@prisma/client';
import { defaultCategoryRows } from '../categories/categories.constants';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /**
   * 사용자와 기본 카테고리 10개(수입 5, 지출 5)를 한 DB 트랜잭션으로 만듭니다(Prisma 중첩 쓰기).
   * 이메일이 이미 있으면 Prisma P2002 에러가 납니다. 호출하는 쪽에서 처리하세요.
   */
  create(data: { email: string; passwordHash: string }): Promise<User> {
    return this.prisma.user.create({
      data: { ...data, categories: { createMany: { data: defaultCategoryRows() } } },
    });
  }
}
