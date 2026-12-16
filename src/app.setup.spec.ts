import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { setupSwagger, SWAGGER_PATH } from './app.setup';
import { NodeEnv } from './config/env.validation';

function fakeApp(env: Record<string, unknown>): INestApplication {
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return {
    get: (token: unknown) => {
      if (token !== ConfigService) throw new Error('unexpected token');
      return config;
    },
  } as unknown as INestApplication;
}

describe('setupSwagger', () => {
  let createDocument: jest.SpyInstance;
  let setup: jest.SpyInstance;

  beforeEach(() => {
    createDocument = jest
      .spyOn(SwaggerModule, 'createDocument')
      .mockReturnValue({} as OpenAPIObject);
    setup = jest.spyOn(SwaggerModule, 'setup').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([NodeEnv.Development, NodeEnv.Test])('%s에서는 Swagger를 붙인다', (nodeEnv) => {
    const app = fakeApp({ NODE_ENV: nodeEnv });

    expect(setupSwagger(app)).toBe(true);
    expect(setup).toHaveBeenCalledWith(SWAGGER_PATH, app, expect.anything());
  });

  it('production에서는 기본으로 Swagger를 붙이지 않는다', () => {
    expect(setupSwagger(fakeApp({ NODE_ENV: NodeEnv.Production }))).toBe(false);
    expect(createDocument).not.toHaveBeenCalled();
    expect(setup).not.toHaveBeenCalled();
  });

  it('production이라도 SWAGGER_ENABLED=true면 붙인다', () => {
    const app = fakeApp({ NODE_ENV: NodeEnv.Production, SWAGGER_ENABLED: true });

    expect(setupSwagger(app)).toBe(true);
    expect(setup).toHaveBeenCalledWith(SWAGGER_PATH, app, expect.anything());
  });
});
