import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';
import { DURATION_PATTERN } from '../common/duration';

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

const POSTGRES_URL = /^postgres(ql)?:\/\/.+/;

/**
 * 앱이 기대하는 환경 변수입니다.
 * 앱 시작 시 한 번 검증하고, 실패하면 어떤 값이 잘못됐는지 알려 주고 종료합니다.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 4000;

  @IsUrl({ require_tld: false, require_protocol: true })
  FRONTEND_ORIGIN: string = 'http://localhost:3000';

  /** 앱 런타임 연결 (Supabase에서는 pooler 6543, pgbouncer=true) */
  @Matches(POSTGRES_URL, { message: 'DATABASE_URL must be a postgresql:// URL' })
  DATABASE_URL!: string;

  /** 마이그레이션용 직결 (Supabase에서는 5432) */
  @Matches(POSTGRES_URL, { message: 'DIRECT_URL must be a postgresql:// URL' })
  DIRECT_URL!: string;

  /** access JWT 서명 키. 운영에서는 충분히 긴 무작위 값을 쓰세요. */
  @IsString()
  @MinLength(32, { message: 'JWT_ACCESS_SECRET must be at least 32 characters' })
  JWT_ACCESS_SECRET!: string;

  /** access JWT 유효 기간 (예: 15m) */
  @Matches(DURATION_PATTERN, { message: 'JWT_ACCESS_EXPIRES_IN must look like 15m, 1h, 14d' })
  JWT_ACCESS_EXPIRES_IN!: string;

  /** refresh 토큰 해시(HMAC-SHA256) 키. access 키와 다른 값을 쓰세요. */
  @IsString()
  @MinLength(32, { message: 'JWT_REFRESH_SECRET must be at least 32 characters' })
  JWT_REFRESH_SECRET!: string;

  /** refresh 토큰 유효 기간 (예: 14d) */
  @Matches(DURATION_PATTERN, { message: 'JWT_REFRESH_EXPIRES_IN must look like 15m, 1h, 14d' })
  JWT_REFRESH_EXPIRES_IN!: string;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(env, { skipMissingProperties: false });

  if (errors.length > 0) {
    const details = errors
      .map((error) => `  - ${error.property}: ${Object.values(error.constraints ?? {}).join(', ')}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${details}`);
  }

  return env;
}
