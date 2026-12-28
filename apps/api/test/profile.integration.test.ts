import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { consentNoticeSchema, errorResponseSchema, meSchema } from '@nearby/contracts';
import { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { UsersService } from '../src/modules/users/users.service.js';
import { OWNER_URL, testEnv } from './env.js';

const db = new Pool({ connectionString: OWNER_URL });
let app: INestApplication;
let server: Server;
let token: string;
let lines: string[] = [];

beforeAll(async () => {
  app = await createApp(
    { ...testEnv, LOG_LEVEL: 'debug' },
    { logStream: { write: (line) => void lines.push(line) } },
  );
  await app.init();
  server = (await app.listen(0, '127.0.0.1')) as Server;
});
afterAll(async () => {
  await app.close();
  await db.end();
});

async function signIn(phone: string) {
  const user = await app.get(UsersService).findOrCreate(phone);
  return (await app.get(TokenService).startSession(user.id)).accessToken;
}
beforeEach(async () => {
  await db.query('TRUNCATE users CASCADE');
  lines = [];
  token = await signIn('+919876500001');
});

type Method = 'get' | 'post' | 'put' | 'delete';
const call = (method: Method, path: string, body?: object, as = token) =>
  request(server)[method](`/v1${path}`).auth(as, { type: 'bearer' }).send(body);
const codeOf = (res: request.Response) => errorResponseSchema.parse(res.body).error.code;
const steps = async (as = token) =>
  meSchema.parse((await call('get', '/me', undefined, as)).body).onboarding;

async function agree(as = token) {
  const { version } = consentNoticeSchema.parse((await call('get', '/consent-notice')).body);
  return call('post', '/me/consents', { purpose: 'core_service', noticeVersion: version }, as);
}
const born = (birthDate: string) => call('post', '/me/birth-date', { birthDate });
const yearsAgo = (years: number) => `${new Date().getUTCFullYear() - years}-01-01`;
const PROFILE = {
  displayName: 'Asha',
  gender: 'woman',
  bio: 'Filter coffee and old bookshops',
  occupation: 'Architect',
  showOccupation: false,
};

it('goes through onboarding in order', async () => {
  expect(await steps()).toEqual([
    'consent',
    'birth_date',
    'profile',
    'photos',
    'interests',
    'preferences',
  ]);
  expect(codeOf(await born('1998-01-01'))).toBe('CONSENT_REQUIRED');
  expect(codeOf(await call('put', '/me/profile', PROFILE))).toBe('CONSENT_REQUIRED');

  expect((await agree()).status).toBe(204);
  expect(await steps()).toEqual(['birth_date', 'profile', 'photos', 'interests', 'preferences']);
  expect(codeOf(await call('put', '/me/profile', PROFILE))).toBe('CONFLICT');
  expect(codeOf(await call('get', '/me/profile'))).toBe('NOT_FOUND');

  expect((await born(yearsAgo(25))).status).toBe(204);
  const saved = await call('put', '/me/profile', PROFILE);
  expect(saved.body).toEqual({ ...PROFILE, age: 25 });
  expect(await steps()).toEqual(['photos', 'interests', 'preferences']);
});

describe('consent', () => {
  it('records the version once, and only for the current notice', async () => {
    const old = { purpose: 'core_service', noticeVersion: 'older' };
    expect(codeOf(await call('post', '/me/consents', old))).toBe('CONFLICT');
    await Promise.all([agree(), agree(), agree()]);
    const { rows } = await db.query('SELECT purpose, withdrawn_at FROM consents');
    expect(rows).toEqual([{ purpose: 'core_service', withdrawn_at: null }]);
  });

  it('can be withdrawn and given again, keeping the history', async () => {
    await agree();
    await call('delete', '/me/consents/core_service').expect(204);
    expect((await call('get', '/me/consents')).body).toEqual({ items: [] });
    expect(await steps()).toContain('consent');
    expect(codeOf(await born('1998-01-01'))).toBe('CONSENT_REQUIRED');
    await agree();
    const { rowCount } = await db.query('SELECT 1 FROM consents');
    expect(rowCount).toBe(2);
  });
});

describe('birth date', () => {
  beforeEach(() => agree());

  it('refuses under-18s, does not keep the date, and refuses other dates afterwards', async () => {
    expect(codeOf(await born(yearsAgo(16)))).toBe('UNDERAGE');
    expect(codeOf(await born(yearsAgo(30)))).toBe('UNDERAGE');
    const { rows } = await db.query('SELECT birth_date FROM users');
    expect(rows).toEqual([{ birth_date: null }]);
    expect(await steps()).toContain('birth_date');

    await db.query(`UPDATE users SET age_refused_at = now() - interval '31 days'`);
    await born(yearsAgo(30)).expect(204);
  });

  it('cannot be changed once set, but tolerates a repeat', async () => {
    await born('1998-01-01').expect(204);
    await born('1998-01-01').expect(204);
    expect(codeOf(await born('1990-01-01'))).toBe('CONFLICT');
  });

  it('keeps one answer when two different dates arrive together', async () => {
    const results = await Promise.all([born('1998-01-01'), born('1997-01-01')]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
  });
});

describe('profile', () => {
  beforeEach(async () => {
    await agree();
    await born('1998-01-01');
    await call('put', '/me/profile', PROFILE).expect(200);
  });

  it('replaces the whole profile and leaves other people’s alone', async () => {
    const other = await signIn('+919876500002');
    await call('get', '/me/profile', undefined, other).expect(404);
    const res = await call('put', '/me/profile', { ...PROFILE, bio: ' ', displayName: 'आशा' });
    expect(res.body).toMatchObject({ bio: null, displayName: 'आशा' });
  });

  it('never returns the birth date, phone or verification internals', async () => {
    const res = await call('get', '/me/profile').expect(200);
    expect(Object.keys(res.body as object).sort()).toEqual([
      'age',
      'bio',
      'displayName',
      'gender',
      'occupation',
      'showOccupation',
    ]);
  });

  it('rejects invalid input', async () => {
    const res = await call('put', '/me/profile', { ...PROFILE, displayName: '98765 43210' });
    expect(codeOf(res)).toBe('VALIDATION_FAILED');
  });

  it('is locked while suspended', async () => {
    await db.query(`UPDATE users SET status = 'suspended'`);
    await call('put', '/me/profile', PROFILE).expect(403);
    await call('get', '/me/profile').expect(200);
  });

  it('keeps personal details out of the log', () => {
    expect(lines.length).toBeGreaterThan(0);
    for (const secret of ['Asha', 'Architect', 'coffee', '1998-01-01']) {
      expect(lines.join('')).not.toContain(secret);
    }
  });
});
