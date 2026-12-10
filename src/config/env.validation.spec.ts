import { NodeEnv, validateEnv } from './env.validation';

const DB_URL = 'postgresql://postgres:postgres@localhost:5432/account_book';

describe('validateEnv', () => {
  it('필수 값만 있으면 기본값을 채운다', () => {
    const env = validateEnv({ DATABASE_URL: DB_URL, DIRECT_URL: DB_URL });

    expect(env.NODE_ENV).toBe(NodeEnv.Development);
    expect(env.PORT).toBe(4000);
    expect(env.FRONTEND_ORIGIN).toBe('http://localhost:3000');
  });

  it('문자열 PORT를 숫자로 바꾼다', () => {
    const env = validateEnv({ DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, PORT: '8080' });

    expect(env.PORT).toBe(8080);
  });

  it('DATABASE_URL이 없으면 실패한다', () => {
    expect(() => validateEnv({ DIRECT_URL: DB_URL })).toThrow(/DATABASE_URL/);
  });

  it('postgres URL이 아니면 실패한다', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mysql://localhost/db', DIRECT_URL: DB_URL })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('잘못된 PORT는 실패한다', () => {
    expect(() => validateEnv({ DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, PORT: 'abc' })).toThrow(
      /PORT/,
    );
  });
});
