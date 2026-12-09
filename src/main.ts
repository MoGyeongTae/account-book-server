import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { API_PREFIX, configureApp, setupSwagger, SWAGGER_PATH } from './app.setup';
import { EnvironmentVariables } from './config/env.validation';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();

  configureApp(app);
  setupSwagger(app);

  const port = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService).get('PORT', {
    infer: true,
  });
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`API     http://localhost:${port}/${API_PREFIX}`);
  logger.log(`Swagger http://localhost:${port}/${SWAGGER_PATH}`);
}

void bootstrap();
