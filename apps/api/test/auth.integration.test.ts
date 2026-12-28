import type { Server } from 'node:http';
import { Controller, Get, type INestApplication, Module } from '@nestjs/common';
import { authSessionsSchema, errorResponseSchema, meSchema, tokensSchema } from '@nearby/contracts';
import type { Redis } from 'ioredis';
import { SignJWT } from 'jose';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { ApiContract } from '../src/common/http/contract.js';
import { REDIS } from '../src/redis/redis.module.js';
import { OWNER_URL, testEnv } from './env.js';

@Controller('members')
class MembersController {
  @Get()
  @ApiContract({ summary: 'Active accounts only', access: 'active', response: null, status: 204 })
  get() {
    return undefined;
  }
}
@Module({ controllers: [MembersController] })
class MembersModule {}

const PHONE = '+919876500001';
const OTHER = '+919876500002';
const db = new Pool({ connectionString: OWNER_URL });
let app: INestApplication;
let server: Server;
let redis: Redis;
let lines: string[] = [];

beforeAll(async () => {
  app = await createApp(
    { ...testEnv, LOG_LEVEL: 'info', OTP_MAX_PER_PHONE_PER_DAY: 3 },
    { imports: [MembersModule], logStream: { write: (line) => void lines.push(line) } },
  );
  await app.init();
  // One listening server, so parallel requests do not race to open their own.
  server = (await app.listen(0, '127.0.0.1')) as Server;
  redis = app.get<Redis>(REDIS);
});
afterAll(async () => {
  await app.close();
  await db.end();
});
beforeEach(async () => {
  await db.query('TRUNCATE users CASCADE');
  await redis.flushdb();
  lines = [];
});

const api = () => request(server);
const errorOf = (res: request.Response) => errorResponseSchema.parse(res.body).error;
const requestCode = (phone = PHONE) => api().post('/v1/auth/otp/request').send({ phone });
const verify = (code: string, phone = PHONE) =>
  api().post('/v1/auth/otp/verify').send({ phone, code, deviceLabel: 'Test phone' });
const refresh = (refreshToken: string) => api().post('/v1/auth/refresh').send({ refreshToken });
const me = (accessToken: string) => api().get('/v1/me').auth(accessToken, { type: 'bearer' });
/** The code as a developer would read it: from the log. */
const lastCode = () =>
  [...lines.join('').matchAll(/number ending \d{4}: (\d{6})/g)].at(-1)?.[1] ?? '';
const wrong = (code: string) => (code === '000000' ? '000001' : '000000');

async function signIn(phone = PHONE) {
  lines = [];
  await requestCode(phone).expect(202);
  const res = await verify(lastCode(), phone).expect(200);
  return tokensSchema.parse(res.body);
}
const allowResend = async () => redis.del(await redis.keys('limit:otp:resend:*'));

describe('requesting a code', () => {
  it('answers the same for new and existing numbers', async () => {
    const first = await requestCode();
    await verify(lastCode()).expect(200);
    await allowResend();
    const second = await requestCode();
    expect(second.status).toBe(first.status);
    expect(second.body).toEqual(first.body);
  });

  it.each(['9876500001', '+14155550100', '+915876500001', '+9198765000011', ''])(
    'rejects %s',
    async (phone) => {
      const res = await requestCode(phone);
      expect(errorOf(res).code).toBe('VALIDATION_FAILED');
    },
  );

  it('limits resending and says how long to wait', async () => {
    await requestCode().expect(202);
    const res = await requestCode();
    expect(res.status).toBe(429);
    const { retryAfterSeconds } = errorOf(res);
    expect(retryAfterSeconds).toBeGreaterThan(0);
    expect(retryAfterSeconds).toBeLessThanOrEqual(30);
    expect(res.headers['retry-after']).toBe(String(retryAfterSeconds));
  });

  it('limits codes per number per day, without affecting other numbers', async () => {
    for (let i = 0; i < 3; i++) {
      await requestCode().expect(202);
      await allowResend();
    }
    await requestCode().expect(429);
    await requestCode(OTHER).expect(202);
  });

  it('sends only one code when asked many times at once', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => requestCode()));
    expect(results.filter((r) => r.status === 202)).toHaveLength(1);
  });
});

describe('verifying a code', () => {
  it('creates one onboarding account and reuses it', async () => {
    const first = meSchema.parse((await me((await signIn()).accessToken)).body);
    await allowResend();
    const second = meSchema.parse((await me((await signIn()).accessToken)).body);
    expect(first.status).toBe('onboarding');
    expect(second.id).toBe(first.id);
  });

  it('accepts a code once, even when sent twice at the same time', async () => {
    await requestCode();
    const code = lastCode();
    const results = await Promise.all([verify(code), verify(code), verify(code)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400, 400]);
  });

  it('allows five guesses, even in parallel, then discards the code', async () => {
    await requestCode();
    const code = lastCode();
    const guesses = await Promise.all(Array.from({ length: 12 }, () => verify(wrong(code))));
    expect(guesses.filter((r) => errorOf(r).code === 'OTP_INCORRECT')).toHaveLength(5);
    expect(errorOf(await verify(code)).code).toBe('OTP_EXPIRED');
  });

  it('does not accept a code for another number', async () => {
    await requestCode();
    const code = lastCode();
    await requestCode(OTHER);
    expect(errorOf(await verify(code, '+919876500003')).code).toBe('OTP_EXPIRED');
  });

  it('replaces an earlier code', async () => {
    await requestCode();
    const old = lastCode();
    await allowResend();
    await requestCode();
    if (old !== lastCode()) expect(errorOf(await verify(old)).code).toBe('OTP_INCORRECT');
    await verify(lastCode()).expect(200);
  });

  it('refuses a banned account', async () => {
    await signIn();
    await db.query(`UPDATE users SET status = 'banned'`);
    await allowResend();
    await requestCode();
    expect(errorOf(await verify(lastCode())).code).toBe('ACCOUNT_BANNED');
  });
});

describe('refresh tokens', () => {
  it('rotate, and the new pair works', async () => {
    const first = await signIn();
    const second = tokensSchema.parse((await refresh(first.refreshToken)).body);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    await me(second.accessToken).expect(200);
    await refresh(second.refreshToken).expect(200);
  });

  it('can be retried after a lost response, with the same result', async () => {
    const { refreshToken } = await signIn();
    const results = await Promise.all([refresh(refreshToken), refresh(refreshToken)]);
    const [a, b] = results.map((r) => tokensSchema.parse(r.body).refreshToken);
    expect(a).toBe(b);
    await refresh(a as string).expect(200);
  });

  it('end the session for everyone when an old one is reused later', async () => {
    const stolen = await signIn();
    const current = tokensSchema.parse((await refresh(stolen.refreshToken)).body);
    await db.query(`UPDATE auth_sessions SET rotated_at = now() - interval '2 minutes'`);
    await refresh(stolen.refreshToken).expect(401);
    await refresh(current.refreshToken).expect(401);
    await me(current.accessToken).expect(401);
  });

  it('end the session when a much older one is reused', async () => {
    const first = await signIn();
    const second = tokensSchema.parse((await refresh(first.refreshToken)).body);
    const third = tokensSchema.parse((await refresh(second.refreshToken)).body);
    await refresh(first.refreshToken).expect(401);
    await refresh(third.refreshToken).expect(401);
  });

  it('expire, and reject nonsense', async () => {
    const { refreshToken } = await signIn();
    await db.query(`UPDATE auth_sessions SET expires_at = now() - interval '1 second'`);
    await refresh(refreshToken).expect(401);
    await refresh('nonsense').expect(401);
  });
});

describe('access', () => {
  it('needs a valid, unexpired token signed with our key', async () => {
    const { accessToken } = await signIn();
    const claims = JSON.parse(
      Buffer.from(accessToken.split('.')[1] as string, 'base64url').toString(),
    ) as { sub: string; sid: string };
    const forged = await new SignJWT({ sid: claims.sid })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.sub)
      .setIssuer('nearby')
      .setExpirationTime('10m')
      .sign(Buffer.from(testEnv.AUTH_SECRET));
    const none = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${accessToken.split('.')[1]}.`;
    await api().get('/v1/me').expect(401);
    for (const token of [forged, none, 'x']) await me(token).expect(401);
    await me(accessToken).expect(200);
  });

  it('stops on the next request after signing out or being banned', async () => {
    const a = await signIn();
    await api().post('/v1/auth/logout').auth(a.accessToken, { type: 'bearer' }).expect(204);
    await me(a.accessToken).expect(401);
    await refresh(a.refreshToken).expect(401);

    const b = await signIn(OTHER);
    await db.query(`UPDATE users SET status = 'banned'`);
    await me(b.accessToken).expect(401);
    await refresh(b.refreshToken).expect(401);
  });

  it('keeps unfinished and suspended accounts out of active-only endpoints', async () => {
    const { accessToken } = await signIn();
    const members = () => api().get('/v1/members').auth(accessToken, { type: 'bearer' });
    await members().expect(403);
    await db.query(`UPDATE users SET status = 'active', birth_date = '1998-01-01'`);
    await members().expect(204);
    await db.query(`UPDATE users SET status = 'suspended'`);
    await members().expect(403);
    await me(accessToken).expect(200);
  });

  it('lists my devices and signs one out, but never someone else’s', async () => {
    const mine = await signIn();
    await allowResend();
    const phone2 = await signIn();
    const stranger = await signIn(OTHER);
    const list = (token: string) => api().get('/v1/auth/sessions').auth(token, { type: 'bearer' });
    const { items } = authSessionsSchema.parse((await list(mine.accessToken)).body);
    expect(items.map((s) => s.current).sort()).toEqual([false, true]);
    const other = items.find((s) => !s.current)?.id as string;
    const end = (token: string) =>
      api().delete(`/v1/auth/sessions/${other}`).auth(token, { type: 'bearer' });
    await end(stranger.accessToken).expect(404);
    await me(phone2.accessToken).expect(200);
    await end(mine.accessToken).expect(204);
    await me(phone2.accessToken).expect(401);
  });
});

describe('stored data', () => {
  it('holds no phone number, code or token in Redis, and no token in PostgreSQL', async () => {
    await requestCode();
    const code = lastCode();
    const keys = await redis.keys('*');
    const values = await Promise.all(
      keys.map((k) => (k.startsWith('limit:') ? redis.get(k) : redis.hgetall(k))),
    );
    const dump = JSON.stringify([keys, values]);
    for (const secret of ['9876500001', code, '127.0.0.1']) expect(dump).not.toContain(secret);
    for (const key of keys) expect(await redis.ttl(key)).toBeGreaterThan(0);

    const { refreshToken } = tokensSchema.parse((await verify(code)).body);
    const { rows } = await db.query('SELECT * FROM auth_sessions');
    expect(JSON.stringify(rows)).not.toContain(refreshToken.slice(37));
    expect(lines.join('')).not.toContain('9876500001');
  });
});
