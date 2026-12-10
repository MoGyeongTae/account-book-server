import { ConflictException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, User } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHmac, randomBytes } from 'node:crypto';
import { parseDurationMs } from '../common/duration';
import { EnvironmentVariables } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { AccessTokenPayload, AuthUser } from './auth.types';
import { AuthResponseDto } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { MeResponseDto } from './dto/me-response.dto';
import { SignupDto } from './dto/signup.dto';

export const INVALID_CREDENTIALS_MESSAGE = '이메일 또는 비밀번호가 올바르지 않습니다.';
export const EMAIL_TAKEN_MESSAGE = '이미 가입된 이메일입니다.';
export const INVALID_REFRESH_MESSAGE = '로그인이 만료되었습니다. 다시 로그인해 주세요.';

/** 컨트롤러가 본문(body)과 쿠키(refreshToken)로 나눠 내려보냅니다. */
export interface IssuedTokens {
  body: AuthResponseDto;
  refreshToken: string;
  refreshExpiresAt: Date;
}

/** rotation 트랜잭션 안에서 다른 요청이 먼저 같은 토큰을 썼을 때 */
class RefreshTokenAlreadyUsedError extends Error {}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly refreshSecret: string;
  private readonly refreshTtlMs: number;
  /** 없는 이메일로 로그인할 때도 argon2 검증 시간을 들여 응답 시간으로 가입 여부가 드러나지 않게 합니다. */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.refreshSecret = config.get('JWT_REFRESH_SECRET', { infer: true });
    this.refreshTtlMs = parseDurationMs(config.get('JWT_REFRESH_EXPIRES_IN', { infer: true }));
  }

  async signup(dto: SignupDto): Promise<IssuedTokens> {
    if (await this.users.findByEmail(dto.email)) {
      throw new ConflictException(EMAIL_TAKEN_MESSAGE);
    }

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    let user: User;
    try {
      user = await this.users.create({ email: dto.email, passwordHash });
    } catch (error) {
      // 동시에 같은 이메일로 가입한 경우 unique 제약에 걸립니다.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(EMAIL_TAKEN_MESSAGE);
      }
      throw error;
    }

    return this.issueTokens(user);
  }

  async login(dto: LoginDto): Promise<IssuedTokens> {
    const user = await this.users.findByEmail(dto.email);

    if (!user) {
      await argon2.verify(await this.getDummyHash(), dto.password).catch(() => false);
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    const valid = await argon2.verify(user.passwordHash, dto.password).catch(() => false);
    if (!valid) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    return this.issueTokens(user);
  }

  /**
   * refresh 토큰을 확인하고 rotation합니다.
   * - 이미 폐기된 토큰이 다시 오면 탈취로 보고 그 사용자의 토큰을 모두 폐기합니다(재사용 감지).
   */
  async refresh(rawToken: string | undefined): Promise<IssuedTokens> {
    if (!rawToken) {
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }

    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hashRefreshToken(rawToken) },
      include: { user: true },
    });

    if (!stored) {
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }

    if (stored.revokedAt) {
      await this.revokeAllForUser(stored.userId, 'reuse of a revoked refresh token');
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }

    if (stored.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
    }

    const next = this.generateRefreshToken();

    try {
      await this.prisma.$transaction(async (tx) => {
        const created = await tx.refreshToken.create({
          data: { userId: stored.userId, tokenHash: next.hash, expiresAt: next.expiresAt },
        });
        // revokedAt이 비어 있을 때만 폐기해서, 같은 토큰으로 동시에 들어온 요청 중 하나만 성공하게 합니다.
        const { count } = await tx.refreshToken.updateMany({
          where: { id: stored.id, revokedAt: null },
          data: { revokedAt: new Date(), replacedById: created.id },
        });
        if (count === 0) {
          throw new RefreshTokenAlreadyUsedError();
        }
      });
    } catch (error) {
      if (error instanceof RefreshTokenAlreadyUsedError) {
        await this.revokeAllForUser(stored.userId, 'concurrent reuse of a refresh token');
        throw new UnauthorizedException(INVALID_REFRESH_MESSAGE);
      }
      throw error;
    }

    return {
      body: await this.buildBody(stored.user),
      refreshToken: next.token,
      refreshExpiresAt: next.expiresAt,
    };
  }

  /** 쿠키의 refresh 토큰을 폐기합니다. 토큰이 없거나 이미 폐기됐어도 조용히 끝냅니다. */
  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) {
      return;
    }

    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.hashRefreshToken(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async getMe(user: AuthUser): Promise<MeResponseDto> {
    const found = await this.users.findById(user.id);
    if (!found) {
      // 토큰은 유효하지만 사용자가 지워진 경우
      throw new UnauthorizedException();
    }
    return { id: found.id, email: found.email, createdAt: found.createdAt };
  }

  /** DB에는 원문 대신 이 해시만 저장합니다. 토큰 자체가 256bit 난수라 빠른 HMAC으로 충분합니다. */
  hashRefreshToken(rawToken: string): string {
    return createHmac('sha256', this.refreshSecret).update(rawToken).digest('hex');
  }

  private async issueTokens(user: User): Promise<IssuedTokens> {
    const next = this.generateRefreshToken();

    await this.prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: next.hash, expiresAt: next.expiresAt },
    });

    return {
      body: await this.buildBody(user),
      refreshToken: next.token,
      refreshExpiresAt: next.expiresAt,
    };
  }

  private async buildBody(user: User): Promise<AuthResponseDto> {
    const payload: AccessTokenPayload = { sub: user.id, email: user.email };
    return {
      accessToken: await this.jwt.signAsync(payload),
      user: { id: user.id, email: user.email },
    };
  }

  private generateRefreshToken(): { token: string; hash: string; expiresAt: Date } {
    const token = randomBytes(32).toString('base64url');
    return {
      token,
      hash: this.hashRefreshToken(token),
      expiresAt: new Date(Date.now() + this.refreshTtlMs),
    };
  }

  private async revokeAllForUser(userId: string, reason: string): Promise<void> {
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    this.logger.warn(`Revoked ${count} refresh token(s) for user ${userId}: ${reason}`);
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= argon2.hash(randomBytes(16).toString('hex'), { type: argon2.argon2id });
    return this.dummyHash;
  }
}
