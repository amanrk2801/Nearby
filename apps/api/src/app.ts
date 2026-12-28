import { ConsoleLogger, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.js';

/** Builds the app exactly as production runs it, so tests exercise the same setup. */
export async function createApp(env: Env): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.forRoot(env), {
    logger: new ConsoleLogger({
      json: env.NODE_ENV === 'production',
      logLevels: env.NODE_ENV === 'test' ? ['fatal'] : ['log', 'warn', 'error', 'fatal'],
    }),
  });
  app.use(helmet());
  app.enableShutdownHooks();
  return app;
}
