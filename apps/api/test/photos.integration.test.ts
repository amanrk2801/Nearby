import type { Server } from 'node:http';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import {
  consentNoticeSchema,
  errorResponseSchema,
  meSchema,
  type MyPhoto,
  myPhotosSchema,
  photoUploadSchema,
} from '@nearby/contracts';
import { Pool } from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { photoKeys } from '../src/modules/media/photo-keys.js';
import { PhotoProcessor } from '../src/modules/media/photo-processor.js';
import { PhotoReviewService } from '../src/modules/media/photo-review.service.js';
import { UsersService } from '../src/modules/users/users.service.js';
import { startWorker } from '../src/start-worker.js';
import { StorageService } from '../src/storage/storage.service.js';
import { OWNER_URL, testEnv } from './env.js';

const db = new Pool({ connectionString: OWNER_URL });
let app: INestApplication;
let worker: INestApplicationContext;
let storage: StorageService;
let processor: PhotoProcessor;
let server: Server;
let token: string;
let userId: string;
let photoFile: Buffer;

const blank = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#c33' } });

beforeAll(async () => {
  app = await createApp(testEnv);
  await app.init();
  server = (await app.listen(0, '127.0.0.1')) as Server;
  worker = await startWorker(testEnv);
  storage = app.get(StorageService);
  processor = worker.get(PhotoProcessor);
  // Taken in Pune, stored sideways, like a real phone photo.
  photoFile = await blank(1200, 800)
    .withExif({
      IFD0: { Make: 'TestPhone' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '18/1 31/1 12/1' },
    })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
});
afterAll(async () => {
  await worker.close();
  await app.close();
  await db.end();
});

async function signIn(phone: string) {
  const user = await app.get(UsersService).findOrCreate(phone);
  return {
    userId: user.id,
    token: (await app.get(TokenService).startSession(user.id)).accessToken,
  };
}
async function member(phone: string) {
  const session = await signIn(phone);
  const { version } = consentNoticeSchema.parse((await call('get', '/consent-notice')).body);
  await call(
    'post',
    '/me/consents',
    { purpose: 'core_service', noticeVersion: version },
    session.token,
  ).expect(204);
  await call('post', '/me/birth-date', { birthDate: '1998-01-01' }, session.token).expect(204);
  return session;
}
beforeEach(async () => {
  await db.query('TRUNCATE users, staff_users, photo_erasures CASCADE');
  ({ userId, token } = await member('+919876500001'));
});

type Method = 'get' | 'post' | 'put' | 'delete';
const call = (method: Method, path: string, body?: object, as = token) =>
  request(server)[method](`/v1${path}`).auth(as, { type: 'bearer' }).send(body);
const codeOf = (res: request.Response) => errorResponseSchema.parse(res.body).error.code;
const list = async (as = token) =>
  myPhotosSchema.parse((await call('get', '/me/photos', undefined, as)).body).items;
const ask = (bytes = photoFile.length, as = token) =>
  call('post', '/me/photos/uploads', { contentType: 'image/jpeg', bytes }, as);

async function send(file = photoFile): Promise<string> {
  const { photoId, url, headers } = photoUploadSchema.parse((await ask(file.length)).body);
  expect((await fetch(url, { method: 'PUT', headers, body: new Uint8Array(file) })).status).toBe(
    200,
  );
  return photoId;
}
async function upload(file = photoFile): Promise<string> {
  const id = await send(file);
  await call('post', `/me/photos/${id}/complete`).expect(204);
  return id;
}
async function settled(id: string): Promise<MyPhoto> {
  for (let i = 0; i < 80; i++) {
    const photo = (await list()).find((p) => p.id === id);
    if (photo && photo.state !== 'processing') return photo;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Photo was not processed in time');
}
const storageKey = async (id: string) =>
  (
    await db.query<{ key: string }>('SELECT storage_key AS key FROM user_photos WHERE id = $1', [
      id,
    ])
  ).rows[0]?.key as string;

/** The running worker may be erasing the same files, and a sweep skips what another one holds. */
const nothingToErase = () =>
  vi.waitFor(
    async () => {
      await processor.sweep();
      expect((await db.query('SELECT 1 FROM photo_erasures')).rowCount).toBe(0);
    },
    { timeout: 5_000, interval: 100 },
  );

describe('a photo', () => {
  it('is cleaned of GPS and camera data, turned upright, and the original is erased', async () => {
    // Make sure the test photo really has what must be removed.
    expect(await sharp(photoFile).metadata()).toMatchObject({ orientation: 6, width: 1200 });
    expect(photoFile.includes('TestPhone')).toBe(true);
    const id = await upload();
    const photo = await settled(id);
    expect(photo.state).toBe('in_review');

    for (const url of [photo.url, photo.thumbnailUrl]) {
      const file = Buffer.from(await (await fetch(url as string)).arrayBuffer());
      const data = await sharp(file).metadata();
      expect(data).toMatchObject({ format: 'jpeg' });
      expect(data.height).toBeGreaterThan(data.width);
      for (const kind of ['exif', 'xmp', 'iptc', 'orientation'] as const) {
        expect(data[kind]).toBeUndefined();
      }
      expect(file.includes('TestPhone')).toBe(false);
    }
    expect(await storage.size('incoming', id)).toBeNull();
  });

  it('cannot be opened without a signed link', async () => {
    const photo = await settled(await upload());
    const unsigned = (photo.url as string).split('?')[0] as string;
    expect((await fetch(unsigned)).status).toBe(403);
  });

  it.each([
    ['not an image', () => Promise.resolve(Buffer.from('<script>alert(1)</script>')), 'unreadable'],
    ['a PNG named as JPEG', () => blank(800, 800).png().toBuffer(), 'unreadable'],
    ['cut off', () => Promise.resolve(photoFile.subarray(0, photoFile.length / 2)), 'unreadable'],
    ['tiny', () => blank(300, 900).jpeg().toBuffer(), 'too_small'],
  ])('is rejected when it is %s', async (_name, file, rejection) => {
    const photo = await settled(await upload(await file()));
    expect(photo).toMatchObject({ state: 'rejected', rejection, url: null });
  });
});

describe('uploading', () => {
  it('needs consent and a birth date first', async () => {
    const newcomer = await signIn('+919876500009');
    expect(codeOf(await ask(1000, newcomer.token))).toBe('CONSENT_REQUIRED');
  });

  it('refuses other file types and large files', async () => {
    expect(codeOf(await ask(6 * 1024 * 1024))).toBe('VALIDATION_FAILED');
    const res = await call('post', '/me/photos/uploads', {
      contentType: 'image/svg+xml',
      bytes: 9,
    });
    expect(codeOf(res)).toBe('VALIDATION_FAILED');
  });

  it('accepts only the announced size', async () => {
    const { url, headers } = photoUploadSchema.parse((await ask(10)).body);
    const res = await fetch(url, { method: 'PUT', headers, body: 'more than ten bytes' });
    expect(res.status).toBe(403);
  });

  it('is not complete until the file has arrived', async () => {
    const { photoId } = photoUploadSchema.parse((await ask()).body);
    expect(codeOf(await call('post', `/me/photos/${photoId}/complete`))).toBe('CONFLICT');
  });

  it('allows six photos, even when many are started at once', async () => {
    const results = await Promise.all(Array.from({ length: 9 }, () => ask()));
    expect(results.filter((r) => r.status === 201)).toHaveLength(6);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
  });

  it('completes onboarding with two usable photos', async () => {
    const steps = async () => meSchema.parse((await call('get', '/me')).body).onboarding;
    await settled(await upload());
    await settled(await upload(Buffer.from('nonsense')));
    expect(await steps()).toContain('photos');
    await settled(await upload());
    expect(await steps()).not.toContain('photos');
  });
});

describe('managing photos', () => {
  it('reorders, but only the exact set', async () => {
    const a = await send();
    const b = await send();
    await call('put', '/me/photos/order', { ids: [b, a] }).expect(204);
    expect((await list()).map((p) => p.id)).toEqual([b, a]);
    expect(codeOf(await call('put', '/me/photos/order', { ids: [a] }))).toBe('CONFLICT');
    expect(codeOf(await call('put', '/me/photos/order', { ids: [a, a] }))).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('erases the files when a photo is removed', async () => {
    const id = await upload();
    await settled(id);
    const { large } = photoKeys(await storageKey(id));
    expect(await storage.size('photos', large)).toBeGreaterThan(0);
    await call('delete', `/me/photos/${id}`).expect(204);
    expect(await list()).toEqual([]);
    await nothingToErase();
    expect(await storage.size('photos', large)).toBeNull();
  });

  it('keeps other people away', async () => {
    const id = await send();
    const other = await member('+919876500002');
    expect(await list(other.token)).toEqual([]);
    await call('post', `/me/photos/${id}/complete`, undefined, other.token).expect(404);
    await call('delete', `/me/photos/${id}`, undefined, other.token).expect(404);
    const order = await call('put', '/me/photos/order', { ids: [id] }, other.token);
    expect(order.status).toBe(409);
    expect(await list()).toHaveLength(1);
  });

  it('allows only removal while suspended', async () => {
    const id = await send();
    await db.query(`UPDATE users SET status = 'suspended'`);
    await ask().expect(403);
    await call('delete', `/me/photos/${id}`).expect(204);
  });
});

describe('the worker', () => {
  it('finds photos whose notification was lost', async () => {
    const id = await send();
    await db.query(`UPDATE user_photos SET uploaded_at = now() - interval '5 minutes'`);
    await processor.sweep();
    expect((await settled(id)).state).toBe('in_review');
  });

  it('clears abandoned uploads, but not recent ones', async () => {
    const old = await send();
    await db.query(`UPDATE user_photos SET created_at = now() - interval '2 hours'`);
    const recent = await send();
    await processor.sweep();
    expect((await list()).map((p) => p.id)).toEqual([recent]);
    expect(await storage.size('incoming', old)).toBeNull();
  });

  it('keeps one result when the same photo is processed twice at once', async () => {
    const id = await send();
    await db.query('UPDATE user_photos SET uploaded_at = now()');
    await Promise.all([processor.process(id), processor.process(id), processor.process(id)]);
    await processor.process(id);
    const photo = await settled(id);
    expect(photo.state).toBe('in_review');
    await processor.sweep();
    expect((await fetch(photo.url as string)).status).toBe(200);
  });

  it('leaves no files behind when the photo is removed during processing', async () => {
    const id = await send();
    await db.query('UPDATE user_photos SET uploaded_at = now()');
    const run = processor.process(id);
    await db.query('DELETE FROM user_photos');
    await run;
    await nothingToErase();
    expect(await storage.size('incoming', id)).toBeNull();
  });
});

describe('review', () => {
  it('decides once, after processing only, and records who did it', async () => {
    const review = app.get(PhotoReviewService);
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO staff_users (email, role) VALUES ('m@example.test', 'moderator') RETURNING id`,
    );
    const staff = (rows[0] as { id: string }).id;
    const id = await send();
    expect(await review.decide(id, 'approve', staff)).toBe(false);
    await call('post', `/me/photos/${id}/complete`).expect(204);
    await settled(id);
    expect(await review.waiting()).toEqual([{ id }]);

    const results = await Promise.all([
      review.decide(id, 'approve', staff),
      review.decide(id, 'approve', staff),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    const actions = await db.query('SELECT staff_id, subject_id FROM moderation_actions');
    expect(actions.rows).toEqual([{ staff_id: staff, subject_id: userId }]);

    // An approved photo can still be taken down, but a rejected one does not come back.
    expect(await review.decide(id, 'reject', staff)).toBe(true);
    expect(await review.decide(id, 'approve', staff)).toBe(false);
  });
});
