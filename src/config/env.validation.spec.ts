import { isSwaggerEnabled, NodeEnv, validateEnv } from './env.validation';

const DB_URL = 'postgresql://postgres:postgres@localhost:5432/account_book';

const BASE = {
  DATABASE_URL: DB_URL,
  DIRECT_URL: DB_URL,
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_SECRET: 'b'.repeat(32),
  JWT_REFRESH_EXPIRES_IN: '14d',
};

describe('validateEnv', () => {
  it('필수 값만 있으면 기본값을 채운다', () => {
    const env = validateEnv({ ...BASE });

    expect(env.NODE_ENV).toBe(NodeEnv.Development);
    expect(env.PORT).toBe(4000);
    expect(env.FRONTEND_ORIGIN).toBe('http://localhost:3000');
  });

  it('문자열 PORT를 숫자로 바꾼다', () => {
    const env = validateEnv({ ...BASE, PORT: '8080' });

    expect(env.PORT).toBe(8080);
  });

  it('DATABASE_URL이 없으면 실패한다', () => {
    const env: Record<string, unknown> = { ...BASE };
    delete env.DATABASE_URL;
    expect(() => validateEnv(env)).toThrow(/DATABASE_URL/);
  });

  it('postgres URL이 아니면 실패한다', () => {
    expect(() => validateEnv({ ...BASE, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('잘못된 PORT는 실패한다', () => {
    expect(() => validateEnv({ ...BASE, PORT: 'abc' })).toThrow(/PORT/);
  });

  it.each([
    'JWT_ACCESS_SECRET',
    'JWT_ACCESS_EXPIRES_IN',
    'JWT_REFRESH_SECRET',
    'JWT_REFRESH_EXPIRES_IN',
  ] as const)('%s가 없으면 실패한다', (key) => {
    const env: Record<string, unknown> = { ...BASE };
    delete env[key];
    expect(() => validateEnv(env)).toThrow(new RegExp(key));
  });

  it('JWT 비밀 값이 32자보다 짧으면 실패한다', () => {
    expect(() => validateEnv({ ...BASE, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('만료 시간 형식이 틀리면 실패한다', () => {
    expect(() => validateEnv({ ...BASE, JWT_REFRESH_EXPIRES_IN: '14 days' })).toThrow(
      /JWT_REFRESH_EXPIRES_IN/,
    );
  });

  it.each(['0s', '0ms', '999ms', '00m'])('만료 시간이 1초 미만(%s)이면 실패한다', (value) => {
    expect(() => validateEnv({ ...BASE, JWT_ACCESS_EXPIRES_IN: value })).toThrow(
      /JWT_ACCESS_EXPIRES_IN/,
    );
    expect(() => validateEnv({ ...BASE, JWT_REFRESH_EXPIRES_IN: value })).toThrow(
      /JWT_REFRESH_EXPIRES_IN/,
    );
  });

  it('만료 시간이 1초(1000ms)면 통과한다', () => {
    expect(() =>
      validateEnv({ ...BASE, JWT_ACCESS_EXPIRES_IN: '1000ms', JWT_REFRESH_EXPIRES_IN: '1s' }),
    ).not.toThrow();
  });

  it('access와 refresh 비밀 값이 같으면 실패한다', () => {
    expect(() => validateEnv({ ...BASE, JWT_REFRESH_SECRET: BASE.JWT_ACCESS_SECRET })).toThrow(
      /must be different from JWT_ACCESS_SECRET/,
    );
  });

  it('SWAGGER_ENABLED가 없으면 undefined로 둔다', () => {
    expect(validateEnv({ ...BASE }).SWAGGER_ENABLED).toBeUndefined();
    expect(validateEnv({ ...BASE, SWAGGER_ENABLED: '' }).SWAGGER_ENABLED).toBeUndefined();
  });

  it.each([
    ['true', true],
    ['TRUE', true],
    ['false', false],
    [' false ', false],
  ])('SWAGGER_ENABLED=%j를 boolean으로 바꾼다', (raw, expected) => {
    expect(validateEnv({ ...BASE, SWAGGER_ENABLED: raw }).SWAGGER_ENABLED).toBe(expected);
  });

  it.each(['yes', '1', 'on'])('SWAGGER_ENABLED가 true/false가 아니면(%s) 실패한다', (raw) => {
    expect(() => validateEnv({ ...BASE, SWAGGER_ENABLED: raw })).toThrow(/SWAGGER_ENABLED/);
  });
});

describe('isSwaggerEnabled', () => {
  it.each([NodeEnv.Development, NodeEnv.Test])('%s에서는 기본으로 켠다', (nodeEnv) => {
    expect(isSwaggerEnabled({ NODE_ENV: nodeEnv })).toBe(true);
  });

  it('production에서는 기본으로 끈다', () => {
    expect(isSwaggerEnabled({ NODE_ENV: NodeEnv.Production })).toBe(false);
  });

  it('production이라도 SWAGGER_ENABLED=true면 켠다', () => {
    expect(isSwaggerEnabled({ NODE_ENV: NodeEnv.Production, SWAGGER_ENABLED: true })).toBe(true);
  });

  it('SWAGGER_ENABLED=false면 development에서도 끈다', () => {
    expect(isSwaggerEnabled({ NODE_ENV: NodeEnv.Development, SWAGGER_ENABLED: false })).toBe(false);
  });

  it('production 값으로 검증한 env는 Swagger가 꺼진다', () => {
    expect(isSwaggerEnabled(validateEnv({ ...BASE, NODE_ENV: 'production' }))).toBe(false);
    expect(
      isSwaggerEnabled(validateEnv({ ...BASE, NODE_ENV: 'production', SWAGGER_ENABLED: 'true' })),
    ).toBe(true);
  });
});
