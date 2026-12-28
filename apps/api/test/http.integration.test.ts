import type { Server } from 'node:http';
import SwaggerParser from '@apidevtools/swagger-parser';
import {
  Body,
  Controller,
  Get,
  Inject,
  type INestApplication,
  Logger,
  Module,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { errorResponseSchema } from '@nearby/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp, describeApi } from '../src/app.js';
import { AppError } from '../src/common/http/app-error.js';
import { ApiContract } from '../src/common/http/contract.js';
import { DB, type Database } from '../src/database/database.module.js';
import { users } from '../src/database/schema/index.js';
import { testEnv } from './env.js';

const PHONE = '+919876500001';
const params = z.object({ id: z.uuid() });
const query = z.object({ limit: z.coerce.number().int().max(50).default(20) });
const body = z.object({ name: z.string().min(2) });
const response = z.object({ name: z.string() });

@Controller('probe')
class ProbeController {
  constructor(@Inject(DB) private readonly db: Database) {}

  @Post('items/:id')
  @ApiContract({
    summary: 'Echo',
    access: 'public',
    status: 201,
    params,
    query,
    body,
    response: z.object({ id: z.string(), limit: z.number(), name: z.string() }),
  })
  echo(@Param() p: unknown, @Query() q: object, @Body() b: object) {
    return { ...(p as object), ...q, ...b, phone: PHONE };
  }

  @Get('undeclared')
  @ApiContract({
    summary: 'Reads input it did not declare',
    access: 'public',
    response: z.object({ seen: z.boolean() }),
  })
  undeclared(@Query() q: unknown) {
    return { seen: q !== undefined };
  }

  @Get('missing-contract')
  missing() {
    return { phone: PHONE };
  }

  @Get('wrong-response')
  @ApiContract({ summary: 'Breaks its contract', access: 'public', response })
  wrong() {
    return { nome: PHONE };
  }

  @Get('hidden')
  @ApiContract({ summary: 'Expected failure', access: 'public', response })
  hidden() {
    throw new AppError('NOT_FOUND', 'Profile not found');
  }

  @Post('duplicate')
  @ApiContract({ summary: 'Real database failure', access: 'public', response: null })
  async duplicate() {
    const user = { phoneE164: PHONE, phoneHmac: Buffer.from('x') };
    await this.db.insert(users).values([user, user]);
  }

  @Post('busy')
  @ApiContract({ summary: 'More work than connections', access: 'public', response: null })
  async busy() {
    const slow = () => this.db.execute('SELECT pg_sleep(3.5)');
    // Two connections, so the third waits too long. The others must end before the next test.
    const results = await Promise.allSettled([slow(), slow(), slow()]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
  }

  @Get('careless-log')
  @ApiContract({
    summary: 'Logs things it should not',
    access: 'public',
    response: null,
    status: 204,
  })
  careless() {
    const logger = new Logger('Probe');
    logger.log({ phone: PHONE, user: { otp: '482913' } }, 'signing in');
    logger.log(`calling ${PHONE} at 18.536277, 73.894102`);
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

let app: INestApplication;
let server: Server;
let lines: string[] = [];

beforeAll(async () => {
  app = await createApp(
    { ...testEnv, LOG_LEVEL: 'info', DATABASE_POOL_MAX: 2 },
    { imports: [ProbeModule], logStream: { write: (line) => void lines.push(line) } },
  );
  await app.init();
  server = app.getHttpServer() as Server;
});
afterAll(() => app.close());
beforeEach(() => (lines = []));

const ID = '0197a1b2-7c3d-7e4f-8a5b-6c7d8e9f0a1b';
const errorOf = (res: request.Response) => errorResponseSchema.parse(res.body).error;

describe('contracts', () => {
  it('validates, converts, and removes fields that are not in the response', async () => {
    const res = await request(server).post(`/v1/probe/items/${ID}?limit=5`).send({ name: 'Asha' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: ID, limit: 5, name: 'Asha' });
  });

  it('reports every invalid field without repeating its value', async () => {
    const res = await request(server).post('/v1/probe/items/nope?limit=99').send({ name: 'Z' });
    expect(res.status).toBe(400);
    const error = errorOf(res);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.fields?.map((f) => f.path)).toEqual(['params.id', 'query.limit', 'body.name']);
    expect(res.text).not.toContain('nope');
  });

  it('hides input the endpoint did not declare', async () => {
    const res = await request(server).get('/v1/probe/undeclared?admin=true');
    expect(res.body).toEqual({ seen: false });
  });

  it.each(['missing-contract', 'wrong-response'])('fails closed: %s', async (path) => {
    const res = await request(server).get(`/v1/probe/${path}`);
    expect(res.status).toBe(500);
    expect(errorOf(res).code).toBe('INTERNAL');
    expect(res.text + lines.join('')).not.toContain('9876500001');
  });

  it('asks to come back later when no database connection is free', async () => {
    const res = await request(server).post('/v1/probe/busy').expect(503);
    expect(errorOf(res)).toMatchObject({ code: 'UNAVAILABLE', retryAfterSeconds: 5 });
    expect(res.headers['retry-after']).toBe('5');
  });
});

describe('errors', () => {
  it('passes on expected failures', async () => {
    const res = await request(server).get('/v1/probe/hidden');
    expect(res.status).toBe(404);
    expect(errorOf(res)).toMatchObject({ code: 'NOT_FOUND', message: 'Profile not found' });
  });

  it('uses the same shape for unknown routes and unversioned paths', async () => {
    for (const path of ['/v1/nothing', '/probe/hidden']) {
      const res = await request(server).get(path);
      expect(res.status).toBe(404);
      expect(errorOf(res)).toMatchObject({ code: 'NOT_FOUND', message: 'Not found' });
    }
  });

  it.each([
    ['{"name": secret', 400, 'MALFORMED_REQUEST'],
    [JSON.stringify({ name: 'x'.repeat(200_000) }), 413, 'PAYLOAD_TOO_LARGE'],
  ])('handles an unreadable body: %.15s', async (payload, status, code) => {
    const res = await request(server)
      .post(`/v1/probe/items/${ID}`)
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(res.status).toBe(status);
    const error = errorOf(res);
    expect(error.code).toBe(code);
    expect(error.requestId).toBe(res.headers['x-request-id']);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text).not.toContain('secret');
  });
});

describe('logs', () => {
  it('ties the response, the error and the request line together by request ID', async () => {
    const res = await request(server).post('/v1/probe/duplicate').set('X-Request-Id', 'forged');
    const { requestId } = errorOf(res);
    expect(requestId).toMatch(/^[0-9a-f-]{36}$/);
    const entries = lines.map((l) => JSON.parse(l) as { req: { id: string }; msg: string });
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.req.id === requestId)).toBe(true);
  });

  it('never contain the phone number from a failed query', async () => {
    const res = await request(server).post('/v1/probe/duplicate');
    expect(res.status).toBe(500);
    const log = lines.join('');
    expect(log).toContain('users_phone_e164_key');
    expect(log + res.text).not.toContain('9876500001');
  });

  it('mask personal data logged by mistake', async () => {
    await request(server).get('/v1/probe/careless-log?phone=9876500001').expect(204);
    const log = lines.join('');
    expect(log).toContain('signing in');
    expect(log).toContain('"path":"/v1/probe/careless-log"');
    for (const secret of ['9876500001', '482913', '18.536277', '73.894102', '127.0.0.1']) {
      expect(log).not.toContain(secret);
    }
  });

  it('skip health checks', async () => {
    await request(server).get('/health/live').expect(200);
    expect(lines).toEqual([]);
  });
});

describe('API documentation', () => {
  it('is valid OpenAPI and follows the contracts', async () => {
    const document = describeApi(app);
    await SwaggerParser.validate(structuredClone(document) as never);
    const echo = document.paths['/v1/probe/items/{id}']?.post;
    expect(echo?.parameters).toMatchObject([
      { name: 'id', in: 'path', required: true },
      { name: 'limit', in: 'query', required: false },
    ]);
    expect(JSON.stringify(echo?.requestBody)).toContain('"minLength":2');
    expect(document.paths['/health/ready']?.get?.responses).toHaveProperty('503');
  });

  it('is served outside production only', async () => {
    await request(server).get('/docs').expect(200);
    const production = await createApp({ ...testEnv, NODE_ENV: 'production' });
    await production.init();
    await request(production.getHttpServer() as Server)
      .get('/docs')
      .expect(404);
    await production.close();
  });
});
