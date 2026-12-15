import { defaultCategoryRows } from '../categories/categories.constants';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  it('create는 사용자와 기본 카테고리 10개를 한 번의 중첩 쓰기(한 트랜잭션)로 만든다', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'u1' });
    const service = new UsersService({ user: { create } } as unknown as PrismaService);

    await service.create({ email: 'a@example.com', passwordHash: 'hash' });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        email: 'a@example.com',
        passwordHash: 'hash',
        categories: { createMany: { data: defaultCategoryRows() } },
      },
    });
    expect(defaultCategoryRows()).toHaveLength(10);
  });
});
