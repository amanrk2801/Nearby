import { type INestApplication, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule, type AppOverrides } from './app.module.js';
import { requestId } from './common/http/request-id.js';
import type { Env } from './config/env.js';

/** Builds the app exactly as production runs it, so tests exercise the same setup. */
export async function createApp(env: Env, overrides?: AppOverrides): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.forRoot(env, overrides), { bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.use(requestId);
  app.use(helmet());
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.enableShutdownHooks();
  // The API description is a map for attackers too, so it is not served in production.
  if (env.NODE_ENV !== 'production') SwaggerModule.setup('docs', app, () => describeApi(app));
  return app;
}

export function describeApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder().setTitle('Nearby API').setVersion('1').build();
  return SwaggerModule.createDocument(app, config);
}
