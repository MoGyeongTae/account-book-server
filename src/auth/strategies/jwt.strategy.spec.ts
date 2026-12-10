import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvironmentVariables } from '../../config/env.validation';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy.validate', () => {
  const strategy = new JwtStrategy({
    get: () => 'a'.repeat(32),
  } as unknown as ConfigService<EnvironmentVariables, true>);

  it('sub와 email이 있으면 { id, email }을 돌려준다', () => {
    expect(strategy.validate({ sub: 'user-id', email: 'user@example.com' })).toEqual({
      id: 'user-id',
      email: 'user@example.com',
    });
  });

  it.each([
    {},
    { sub: 'user-id' },
    { email: 'user@example.com' },
    { sub: '', email: 'user@example.com' },
    { sub: 'user-id', email: '' },
    { sub: 123, email: 'user@example.com' },
    { sub: 'user-id', email: null },
  ])('payload %j는 401', (payload) => {
    expect(() => strategy.validate(payload)).toThrow(UnauthorizedException);
  });
});
