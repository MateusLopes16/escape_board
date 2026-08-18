import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { env, isProd } from './config/env';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Caddy / Cloudflare sit in front in production; without this, req.secure and
  // the client IP are wrong.
  if (isProd) app.set('trust proxy', 1);

  app.setGlobalPrefix('api');
  app.use(cookieParser());
  app.use(
    helmet({
      // The SPA is served by Caddy, not by this process; CSP belongs there.
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  // In development the SPA runs on a different port. In production Caddy serves
  // both from one origin, so this is a no-op safety net rather than a hole.
  app.enableCors({ origin: env.WEB_ORIGIN, credentials: true });

  app.enableShutdownHooks();

  await app.listen(env.API_PORT, '0.0.0.0');
  new Logger('Bootstrap').log(`API listening on http://localhost:${env.API_PORT}/api`);
}

void bootstrap();
