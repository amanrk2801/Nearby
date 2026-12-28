import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { readinessSchema } from '@nearby/contracts';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { Env } from '../src/config/env.js';
import { testEnv } from './env.js';

let app: INestApplication;

async function start(overrides: Partial<Env> = {}): Promise<Server> {
  app = await createApp({ ...testEnv, ...overrides });
  await app.init();
  return app.getHttpServer() as Server;
}

afterEach(() => app.close());

describe('health', () => {
  it('is ready when PostgreSQL and Redis answer', async () => {
    const res = await request(await start()).get('/health/ready');
    expect(res.status).toBe(200);
    expect(readinessSchema.parse(res.body).checks).toEqual({ database: 'up', redis: 'up' });
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('returns 503 without leaking details when Redis is down, and stays live', async () => {
    const server = await start({ REDIS_URL: 'redis://:secret@127.0.0.1:1/0' });
    const ready = await request(server).get('/health/ready');
    expect(ready.status).toBe(503);
    expect(ready.body).toEqual({
      status: 'unavailable',
      checks: { database: 'up', redis: 'down' },
    });
    expect((await request(server).get('/health/live')).status).toBe(200);
  });

  it('returns 503 when PostgreSQL is down', async () => {
    const server = await start({ DATABASE_URL: 'postgresql://a:b@127.0.0.1:1/x' });
    const ready = await request(server).get('/health/ready');
    expect(ready.status).toBe(503);
    expect(readinessSchema.parse(ready.body).checks).toEqual({ database: 'down', redis: 'up' });
  });
});
