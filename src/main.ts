import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { API_PREFIX, configureApp, setupSwagger, SWAGGER_PATH } from './app.setup';
import { EnvironmentVariables } from './config/env.validation';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.enableShutdownHooks();

  // 운영에서는 리버스 프록시(Caddy) 한 단계 뒤에서 돌아갑니다.
  // X-Forwarded-For / X-Forwarded-Proto를 바로 앞 프록시 1개만 믿어서 req.ip, req.protocol을 올바르게 얻습니다.
  app.set('trust proxy', 1);

  configureApp(app);
  const swaggerEnabled = setupSwagger(app);

  const port = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService).get('PORT', {
    infer: true,
  });
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`API     http://localhost:${port}/${API_PREFIX}`);
  if (swaggerEnabled) {
    logger.log(`Swagger http://localhost:${port}/${SWAGGER_PATH}`);
  } else {
    logger.log('Swagger disabled (set SWAGGER_ENABLED=true to enable)');
  }
}

void bootstrap();
