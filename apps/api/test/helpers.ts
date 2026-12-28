import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { errorResponseSchema } from '@nearby/contracts';
import { Redis } from 'ioredis';
import { Pool } from 'pg';
import request from 'supertest';
import { type AppOverrides } from '../src/app.module.js';
import { createApp } from '../src/app.js';
import type { Env } from '../src/config/env.js';
import { TokenService } from '../src/modules/auth/token.service.js';
import { CONSENT_NOTICE } from '../src/modules/users/consent-notice.js';
import { UsersService } from '../src/modules/users/users.service.js';
import { OWNER_URL, testEnv } from './env.js';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface Member {
  id: string;
  phone: string;
  token: string;
}
export interface MemberOptions {
  name?: string;
  gender?: 'woman' | 'man' | 'nonbinary';
  birthDate?: string;
  interestedIn?: string[];
  intents?: string[];
  ageMin?: number;
  ageMax?: number;
}

export const codeOf = (res: request.Response) => errorResponseSchema.parse(res.body).error.code;

/** The real API on a free port, with direct database access for setting things up. */
export async function startTestApi(env: Partial<Env> = {}, overrides?: AppOverrides) {
  const db = new Pool({ connectionString: OWNER_URL });
  const redis = new Redis(testEnv.REDIS_URL);
  const app: INestApplication = await createApp({ ...testEnv, ...env }, overrides);
  await app.init();
  const server = (await app.listen(0, '127.0.0.1')) as Server;
  let next = 1;

  return {
    app,
    db,
    redis,
    server,
    call: (method: Method, path: string, as: { token: string } | null, body?: object) => {
      const req = request(server)[method](`/v1${path}`);
      return (as ? req.auth(as.token, { type: 'bearer' }) : req).send(body);
    },
    /** Empties the database and the limits kept in Redis. */
    async reset() {
      await db.query('TRUNCATE users, staff_users, photo_erasures CASCADE');
      const keys = await redis.keys('*');
      // The queues belong to a running worker.
      const own = keys.filter((key) => !key.startsWith('bull:'));
      if (own.length > 0) await redis.del(own);
    },
    async signIn(phone: string): Promise<Member> {
      const { id } = await app.get(UsersService).findOrCreate(phone);
      return { id, phone, token: (await app.get(TokenService).startSession(id)).accessToken };
    },
    /** A complete, visible account, written straight to the database. */
    async member(options: MemberOptions = {}): Promise<Member> {
      const person = await this.signIn(`+9198${String(next++).padStart(8, '0')}`);
      const { id } = person;
      await db.query(`UPDATE users SET birth_date = $2, status = 'active' WHERE id = $1`, [
        id,
        options.birthDate ?? '1998-01-01',
      ]);
      await db.query(
        `INSERT INTO consents (user_id, purpose, notice_version)
         VALUES ($1, 'core_service', $2), ($1, 'location_discovery', $2)`,
        [id, CONSENT_NOTICE.version],
      );
      await db.query(
        `INSERT INTO user_profiles (user_id, display_name, gender) VALUES ($1, $2, $3)`,
        [id, options.name ?? 'Asha', options.gender ?? 'woman'],
      );
      await db.query(
        `INSERT INTO user_photos (user_id, storage_key, position, status, uploaded_at, processed_at)
         SELECT $1, gen_random_uuid()::text, p, 'approved', now(), now()
         FROM generate_series(0, 1) p`,
        [id],
      );
      await db.query(
        `INSERT INTO user_interests SELECT $1, id FROM interests ORDER BY id LIMIT 3`,
        [id],
      );
      await db.query(
        `INSERT INTO user_preferences (user_id, intents, interested_in, age_min, age_max)
         VALUES ($1, $2::intent[], $3::gender[], $4, $5)`,
        [
          id,
          options.intents ?? ['friendship'],
          options.interestedIn ?? ['woman', 'man', 'nonbinary'],
          options.ageMin ?? 18,
          options.ageMax ?? 60,
        ],
      );
      return person;
    },
    async close() {
      await app.close();
      redis.disconnect();
      await db.end();
    },
  };
}
export type TestApi = Awaited<ReturnType<typeof startTestApi>>;
