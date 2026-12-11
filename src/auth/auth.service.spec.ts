import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '../config/env.validation';
import { JwtService } from '@nestjs/jwt';
import { Prisma, RefreshToken, User } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import {
  AuthService,
  EMAIL_TAKEN_MESSAGE,
  INVALID_ACCESS_MESSAGE,
  INVALID_CREDENTIALS_MESSAGE,
  INVALID_REFRESH_MESSAGE,
} from './auth.service';

const ACCESS_SECRET = 'a'.repeat(32);
const ENV: Record<string, string> = {
  JWT_REFRESH_SECRET: 'r'.repeat(32),
  JWT_REFRESH_EXPIRES_IN: '14d',
};
const DAY_MS = 24 * 60 * 60 * 1000;
const ANY_DATE: unknown = expect.any(Date);

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'user@example.com',
    passwordHash: 'unused',
    budgetCycleStartDay: 1,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function makeStoredToken(
  user: User,
  overrides: Partial<RefreshToken> = {},
): RefreshToken & { user: User } {
  return {
    id: 'token-1',
    userId: user.id,
    tokenHash: 'hash',
    expiresAt: new Date(Date.now() + DAY_MS),
    revokedAt: null,
    replacedById: null,
    createdAt: new Date(),
    user,
    ...overrides,
  };
}

describe('AuthService', () => {
  let service: AuthService;
  let jwt: JwtService;
  let users: { findByEmail: jest.Mock; findById: jest.Mock; create: jest.Mock };
  let refreshToken: {
    create: jest.Mock;
    findUnique: jest.Mock;
    updateMany: jest.Mock;
  };

  beforeEach(() => {
    users = { findByEmail: jest.fn(), findById: jest.fn(), create: jest.fn() };
    refreshToken = {
      create: jest.fn().mockImplementation(({ data }: { data: object }) => ({
        id: 'new-token-id',
        ...data,
      })),
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const prisma = {
      refreshToken,
      // 트랜잭션 콜백에는 같은 가짜 클라이언트를 넘깁니다.
      $transaction: jest.fn((fn: (tx: unknown) => Promise<unknown>) => fn({ refreshToken })),
    };
    const config = { get: (key: string) => ENV[key] };

    jwt = new JwtService({ secret: ACCESS_SECRET, signOptions: { expiresIn: 900 } });
    service = new AuthService(
      prisma as unknown as PrismaService,
      users as unknown as UsersService,
      jwt,
      config as unknown as ConfigService<EnvironmentVariables, true>,
    );
  });

  describe('signup', () => {
    it('argon2id로 해시해 저장하고 access 토큰과 refresh 토큰을 발급한다', async () => {
      users.findByEmail.mockResolvedValue(null);
      users.create.mockImplementation(({ email, passwordHash }: User) =>
        makeUser({ email, passwordHash }),
      );

      const result = await service.signup({ email: 'user@example.com', password: 'password123' });

      const { passwordHash } = users.create.mock.calls[0][0] as { passwordHash: string };
      expect(passwordHash).toMatch(/^\$argon2id\$/);
      expect(await argon2.verify(passwordHash, 'password123')).toBe(true);

      expect(result.body.user).toEqual({ id: makeUser().id, email: 'user@example.com' });
      const payload = await jwt.verifyAsync<{
        sub: string;
        email: string;
        exp: number;
        iat: number;
      }>(result.body.accessToken);
      expect(payload).toMatchObject({ sub: makeUser().id, email: 'user@example.com' });
      expect(payload.exp - payload.iat).toBe(900);

      // DB에는 원문이 아니라 해시만 저장한다
      const stored = refreshToken.create.mock.calls[0][0] as {
        data: { tokenHash: string; expiresAt: Date };
      };
      expect(stored.data.tokenHash).toBe(service.hashRefreshToken(result.refreshToken));
      expect(stored.data.tokenHash).not.toContain(result.refreshToken);
      expect(result.refreshExpiresAt.getTime() - Date.now()).toBeGreaterThan(14 * DAY_MS - 5000);
    });

    it('이미 있는 이메일이면 409', async () => {
      users.findByEmail.mockResolvedValue(makeUser());

      await expect(
        service.signup({ email: 'user@example.com', password: 'password123' }),
      ).rejects.toThrow(new ConflictException(EMAIL_TAKEN_MESSAGE));
      expect(users.create).not.toHaveBeenCalled();
    });

    it('동시 가입으로 unique 제약(P2002)에 걸려도 409', async () => {
      users.findByEmail.mockResolvedValue(null);
      users.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );

      await expect(
        service.signup({ email: 'user@example.com', password: 'password123' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('login', () => {
    it('비밀번호가 맞으면 토큰을 발급한다', async () => {
      users.findByEmail.mockResolvedValue(
        makeUser({ passwordHash: await argon2.hash('password123') }),
      );

      const result = await service.login({ email: 'user@example.com', password: 'password123' });

      expect(result.body.accessToken).toEqual(expect.any(String));
      expect(refreshToken.create).toHaveBeenCalledTimes(1);
    });

    it('비밀번호가 틀린 경우와 이메일이 없는 경우의 에러가 같다', async () => {
      users.findByEmail.mockResolvedValueOnce(
        makeUser({ passwordHash: await argon2.hash('password123') }),
      );
      const wrongPassword = service.login({ email: 'user@example.com', password: 'nope-nope' });
      await expect(wrongPassword).rejects.toThrow(
        new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE),
      );

      users.findByEmail.mockResolvedValueOnce(null);
      const unknownEmail = service.login({ email: 'ghost@example.com', password: 'password123' });
      await expect(unknownEmail).rejects.toThrow(
        new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE),
      );

      expect(refreshToken.create).not.toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it('쿠키가 없으면 401', async () => {
      await expect(service.refresh(undefined)).rejects.toThrow(
        new UnauthorizedException(INVALID_REFRESH_MESSAGE),
      );
    });

    it('모르는 토큰이면 401', async () => {
      refreshToken.findUnique.mockResolvedValue(null);

      await expect(service.refresh('unknown')).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('유효한 토큰이면 폐기하고 새 토큰으로 바꾼다(rotation)', async () => {
      const user = makeUser();
      refreshToken.findUnique.mockResolvedValue(makeStoredToken(user));

      const result = await service.refresh('old-raw-token');

      expect(refreshToken.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tokenHash: service.hashRefreshToken('old-raw-token') },
        }),
      );
      expect(refreshToken.updateMany).toHaveBeenCalledWith({
        where: { id: 'token-1', revokedAt: null, expiresAt: { gt: ANY_DATE } },
        data: { revokedAt: ANY_DATE, replacedById: 'new-token-id' },
      });
      expect(result.refreshToken).not.toBe('old-raw-token');
      expect(result.body.user).toEqual({ id: user.id, email: user.email });
    });

    it('rotation으로 대체된 토큰이 다시 오면 그 사용자의 토큰을 모두 폐기한다(재사용 감지)', async () => {
      const user = makeUser();
      refreshToken.findUnique.mockResolvedValue(
        makeStoredToken(user, { revokedAt: new Date(), replacedById: 'token-2' }),
      );

      await expect(service.refresh('stolen')).rejects.toBeInstanceOf(UnauthorizedException);

      expect(refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: ANY_DATE },
      });
      expect(refreshToken.create).not.toHaveBeenCalled();
    });

    it('로그아웃으로 폐기된 토큰이면 401만 주고 다른 세션은 건드리지 않는다', async () => {
      refreshToken.findUnique.mockResolvedValue(
        makeStoredToken(makeUser(), { revokedAt: new Date(), replacedById: null }),
      );

      await expect(service.refresh('logged-out')).rejects.toThrow(
        new UnauthorizedException(INVALID_REFRESH_MESSAGE),
      );
      expect(refreshToken.updateMany).not.toHaveBeenCalled();
      expect(refreshToken.create).not.toHaveBeenCalled();
    });

    it('동시에 같은 토큰으로 rotation하다 진 요청도 재사용으로 보고 모두 폐기한다', async () => {
      const user = makeUser();
      const stored = makeStoredToken(user);
      refreshToken.findUnique
        .mockResolvedValueOnce(stored)
        // 트랜잭션 실패 뒤 다시 읽으면 다른 요청이 rotation해 둔 상태
        .mockResolvedValueOnce({ ...stored, revokedAt: new Date(), replacedById: 'token-2' });
      refreshToken.updateMany
        .mockResolvedValueOnce({ count: 0 }) // 트랜잭션 안: 다른 요청이 먼저 폐기함
        .mockResolvedValueOnce({ count: 1 }); // 전체 폐기

      await expect(service.refresh('raced')).rejects.toBeInstanceOf(UnauthorizedException);

      expect(refreshToken.updateMany).toHaveBeenLastCalledWith({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: ANY_DATE },
      });
    });

    it('트랜잭션 사이에 만료·로그아웃되어 폐기하지 못하면 401만 주고 전체 폐기는 하지 않는다', async () => {
      const stored = makeStoredToken(makeUser());
      refreshToken.findUnique
        .mockResolvedValueOnce(stored)
        // 다시 읽으면 rotation 흔적(replacedById)이 없음: 경계 시점에 만료됐거나 로그아웃됨
        .mockResolvedValueOnce({ ...stored, revokedAt: null, replacedById: null });
      refreshToken.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(service.refresh('boundary')).rejects.toBeInstanceOf(UnauthorizedException);
      expect(refreshToken.updateMany).toHaveBeenCalledTimes(1);
    });

    it('rotation 중 DB 오류는 401로 바꾸지 않고 그대로 던진다', async () => {
      refreshToken.findUnique.mockResolvedValue(makeStoredToken(makeUser()));
      refreshToken.updateMany.mockRejectedValueOnce(new Error('connection timeout'));

      await expect(service.refresh('raw')).rejects.toThrow('connection timeout');
    });

    it('만료된 토큰이면 401이고 다른 토큰은 건드리지 않는다', async () => {
      refreshToken.findUnique.mockResolvedValue(
        makeStoredToken(makeUser(), { expiresAt: new Date(Date.now() - 1000) }),
      );

      await expect(service.refresh('expired')).rejects.toBeInstanceOf(UnauthorizedException);
      expect(refreshToken.updateMany).not.toHaveBeenCalled();
      expect(refreshToken.create).not.toHaveBeenCalled();
    });
  });

  describe('logout', () => {
    it('토큰을 폐기한다', async () => {
      await service.logout('raw');

      expect(refreshToken.updateMany).toHaveBeenCalledWith({
        where: { tokenHash: service.hashRefreshToken('raw'), revokedAt: null },
        data: { revokedAt: ANY_DATE },
      });
    });

    it('토큰이 없으면 아무것도 하지 않는다', async () => {
      await service.logout(undefined);

      expect(refreshToken.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('getMe', () => {
    it('id, email, createdAt만 돌려준다', async () => {
      const user = makeUser();
      users.findById.mockResolvedValue(user);

      await expect(service.getMe({ id: user.id, email: user.email })).resolves.toEqual({
        id: user.id,
        email: user.email,
        createdAt: user.createdAt,
      });
    });

    it('사용자가 지워졌으면 한국어 메시지로 401', async () => {
      users.findById.mockResolvedValue(null);

      await expect(service.getMe({ id: 'gone', email: 'x@example.com' })).rejects.toThrow(
        new UnauthorizedException(INVALID_ACCESS_MESSAGE),
      );
    });
  });
});
