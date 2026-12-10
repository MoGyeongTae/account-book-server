import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { EnvironmentVariables } from '../../config/env.validation';
import { INVALID_ACCESS_MESSAGE } from '../auth.service';
import { AccessTokenPayload, AuthUser } from '../auth.types';

/** `Authorization: Bearer <access JWT>`를 검증하고 req.user에 { id, email }을 넣습니다. */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService<EnvironmentVariables, true>) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get('JWT_ACCESS_SECRET', { infer: true }),
      algorithms: ['HS256'],
    });
  }

  validate(payload: Partial<Record<keyof AccessTokenPayload, unknown>>): AuthUser {
    const { sub, email } = payload;
    if (!isNonEmptyString(sub) || !isNonEmptyString(email)) {
      throw new UnauthorizedException(INVALID_ACCESS_MESSAGE);
    }
    return { id: sub, email };
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}
