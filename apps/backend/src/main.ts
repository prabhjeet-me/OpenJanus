import { ConsoleLogger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { EnvironmentVariables } from './common/environment/environment.validator.js';

/**
 * OpenJanus admin API. Listens on localhost only; nginx serves it on
 * ADMIN_DOMAIN under /api (VPN only unless ADMIN_PUBLIC=true).
 */
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: new ConsoleLogger({ timestamp: true, prefix: 'OpenJanus Admin' }),
  });
  const config = app.get(ConfigService<EnvironmentVariables, true>);
  // Client IP and https from the local nginx only
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.listen(
    config.get('ADMIN_PORT', { infer: true }),
    config.get('ADMIN_HOST', { infer: true }),
  );
}
await bootstrap();
