import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  validateSync,
} from 'class-validator';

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

  // JWT 값은 인증 단계에서 필수로 바꿉니다. 지금은 자리 표시자입니다.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  JWT_ACCESS_SECRET?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  JWT_ACCESS_EXPIRES_IN?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  JWT_REFRESH_SECRET?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  JWT_REFRESH_EXPIRES_IN?: string;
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
