import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DynamicModule } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import type { Options } from 'pino-http';
import type { Env } from '../../config/env.js';
import { mask, safeError } from './safe-error.js';

/** Names that must never be logged, as a top-level key or one level down. */
const SECRET_KEYS = [
  'authorization',
  'body',
  'cell',
  'code',
  'cookie',
  'fcmToken',
  'lat',
  'lng',
  'otp',
  'password',
  'phone',
  'phoneE164',
  'refreshToken',
  'token',
];

/** JSON logs with a fixed list of request fields: no headers, bodies, query strings or IPs. */
export function loggingModule(env: Env, stream?: DestinationStream): DynamicModule {
  const options: Options = {
    level: env.LOG_LEVEL,
    // pino-http would otherwise add its own request, response and error details.
    wrapSerializers: false,
    serializers: {
      req: (req: IncomingMessage) => ({
        id: req.id,
        method: req.method,
        path: (req as IncomingMessage & { originalUrl?: string }).originalUrl?.split('?')[0],
      }),
      res: (res: ServerResponse) => ({ status: res.statusCode }),
      err: (error: unknown) => safeError(error),
    },
    redact: { paths: SECRET_KEYS.flatMap((key) => [key, `*.${key}`]), censor: '[redacted]' },
    hooks: {
      logMethod(args, method) {
        const masked = args.map((arg: unknown) => (typeof arg === 'string' ? mask(arg) : arg));
        method.apply(this, masked as typeof args);
      },
    },
    genReqId: (req) => req.id,
    customLogLevel: (_req, res) => (res.statusCode >= 500 ? 'error' : 'info'),
    // The error filter has already logged the cause; this line records only the outcome.
    customErrorObject: () => ({}),
    autoLogging: { ignore: (req) => req.url?.startsWith('/health/') ?? false },
    ...(env.NODE_ENV === 'development' &&
      !stream && {
        transport: { target: 'pino-pretty', options: { singleLine: true, ignore: 'pid,hostname' } },
      }),
  };
  return LoggerModule.forRoot({ pinoHttp: stream ? [options, stream] : options });
}
