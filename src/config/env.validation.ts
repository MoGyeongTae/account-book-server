import 'reflect-metadata';
import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';
import { DURATION_PATTERN, parseDurationMs } from '../common/duration';

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

const POSTGRES_URL = /^postgres(ql)?:\/\/.+/;

/**
 * 'true' / 'false' 문자열을 boolean으로 바꿉니다.
 * 비어 있으면 undefined(미지정)로 보고, 그 밖의 값은 그대로 둬서 @IsBoolean 검증에서 걸리게 합니다.
 * (enableImplicitConversion은 'false'도 true로 바꾸므로 직접 변환합니다.)
 */
function parseBooleanFlag(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return value;
}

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

  /**
   * Swagger(/docs) 노출 여부. 지정하지 않으면 production에서는 끄고, 그 밖에서는 켭니다.
   * 운영에서 잠깐 문서를 봐야 할 때만 true로 켜세요.
   */
  @IsOptional()
  @Transform(({ obj }: { obj: Record<string, unknown> }) => parseBooleanFlag(obj.SWAGGER_ENABLED))
  @IsBoolean({ message: 'SWAGGER_ENABLED must be true or false' })
  SWAGGER_ENABLED?: boolean;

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

/** SWAGGER_ENABLED를 지정하면 그 값을 따르고, 아니면 production이 아닐 때만 켭니다. */
export function isSwaggerEnabled(
  env: Pick<EnvironmentVariables, 'NODE_ENV' | 'SWAGGER_ENABLED'>,
): boolean {
  return env.SWAGGER_ENABLED ?? env.NODE_ENV !== NodeEnv.Production;
}

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const problems = validateSync(env, { skipMissingProperties: false }).map(
    (error) => `  - ${error.property}: ${Object.values(error.constraints ?? {}).join(', ')}`,
  );

  // 형식 검증을 통과한 값끼리 비교하는 규칙입니다.
  if (problems.length === 0) {
    problems.push(...crossFieldProblems(env));
  }

  if (problems.length > 0) {
    throw new Error(`Invalid environment variables:\n${problems.join('\n')}`);
  }

  return env;
}

/** 기간은 1초 이상이어야 합니다. jsonwebtoken에 초 단위로 넘길 때 0이 되지 않게 합니다. */
const MIN_TOKEN_TTL_MS = 1000;

function crossFieldProblems(env: EnvironmentVariables): string[] {
  const problems: string[] = [];

  for (const key of ['JWT_ACCESS_EXPIRES_IN', 'JWT_REFRESH_EXPIRES_IN'] as const) {
    if (parseDurationMs(env[key]) < MIN_TOKEN_TTL_MS) {
      problems.push(`  - ${key}: must be at least 1s`);
    }
  }

  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    problems.push('  - JWT_REFRESH_SECRET: must be different from JWT_ACCESS_SECRET');
  }

  return problems;
}
