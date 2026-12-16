import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { EnvironmentVariables, isSwaggerEnabled } from './config/env.validation';

export const API_PREFIX = 'api';
export const SWAGGER_PATH = 'docs';

/**
 * 전역 설정을 한곳에 모읍니다.
 * main.ts와 e2e 테스트가 같은 설정으로 앱을 띄우도록 공유합니다.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);

  app.setGlobalPrefix(API_PREFIX);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // refresh 토큰을 httpOnly 쿠키로 주고받으므로 credentials를 허용합니다.
  app.enableCors({
    origin: config.get('FRONTEND_ORIGIN', { infer: true }),
    credentials: true,
  });

  app.use(cookieParser());
}

/**
 * Swagger(/docs)를 붙입니다. production에서는 SWAGGER_ENABLED=true일 때만 켭니다.
 * @returns Swagger를 붙였으면 true
 */
export function setupSwagger(app: INestApplication): boolean {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  const enabled = isSwaggerEnabled({
    NODE_ENV: config.get('NODE_ENV', { infer: true }),
    SWAGGER_ENABLED: config.get('SWAGGER_ENABLED', { infer: true }),
  });
  if (!enabled) {
    return false;
  }

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Account Book API')
      .setDescription('가계부 백엔드 API')
      .setVersion('0.1.0')
      .addBearerAuth()
      .addCookieAuth('refresh_token')
      .build(),
  );

  SwaggerModule.setup(SWAGGER_PATH, app, document);
  return true;
}
