import { InternalServerErrorException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '../config/env.validation';
import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { REFRESH_COOKIE_NAME } from './auth.constants';
import { AuthService } from './auth.service';

describe('AuthController.refresh', () => {
  let refresh: jest.Mock;
  let controller: AuthController;
  let res: { cookie: jest.Mock; clearCookie: jest.Mock };
  const req = { cookies: { [REFRESH_COOKIE_NAME]: 'raw-token' } } as unknown as Request;

  beforeEach(() => {
    refresh = jest.fn();
    res = { cookie: jest.fn(), clearCookie: jest.fn() };
    controller = new AuthController(
      { refresh } as unknown as AuthService,
      { get: () => 'development' } as unknown as ConfigService<EnvironmentVariables, true>,
    );
  });

  it('토큰이 무효(401)면 쿠키를 지운다', async () => {
    refresh.mockRejectedValue(new UnauthorizedException());

    await expect(controller.refresh(req, res as unknown as Response)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(res.clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      expect.objectContaining({ path: '/api/auth', httpOnly: true }),
    );
  });

  it.each([new Error('connection timeout'), new InternalServerErrorException()])(
    '일시적 오류(%s)에는 쿠키를 지우지 않는다',
    async (error) => {
      refresh.mockRejectedValue(error);

      await expect(controller.refresh(req, res as unknown as Response)).rejects.toBe(error);
      expect(res.clearCookie).not.toHaveBeenCalled();
    },
  );

  it('성공하면 새 쿠키를 심는다', async () => {
    refresh.mockResolvedValue({
      body: { accessToken: 'at', user: { id: 'id', email: 'e@example.com' } },
      refreshToken: 'new-raw',
      refreshExpiresAt: new Date(Date.now() + 1000),
    });

    await controller.refresh(req, res as unknown as Response);

    expect(refresh).toHaveBeenCalledWith('raw-token');
    expect(res.cookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      'new-raw',
      expect.objectContaining({ sameSite: 'lax', path: '/api/auth' }),
    );
    expect(res.clearCookie).not.toHaveBeenCalled();
  });
});
