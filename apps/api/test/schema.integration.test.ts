import { NEARBY_RADII_M } from '@nearby/contracts';
import { eq, is } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMigrations } from '../src/database/migrate.js';
import * as schema from '../src/database/schema/index.js';
import { APP_URL, OWNER_URL } from './env.js';

const app = new Pool({ connectionString: APP_URL });
const owner = new Pool({ connectionString: OWNER_URL });
afterAll(() => Promise.all([app.end(), owner.end()]));

let a: string;
let b: string;

async function createUser(phone: string): Promise<string> {
  const { rows } = await app.query<{ id: string }>(
    `INSERT INTO users (phone_e164, phone_hmac, birth_date, status)
     VALUES ($1, '\\x00', '1998-01-01', 'active') RETURNING id`,
    [phone],
  );
  return (rows[0] as { id: string }).id;
}

beforeEach(async () => {
  await owner.query('TRUNCATE users, staff_users CASCADE');
  [a, b] = [await createUser('+919000000001'), await createUser('+919000000002')];
});

const startSession = (radius: number, hours = 2) =>
  app.query(
    `INSERT INTO active_sessions (user_id, cell_center, radius_m, intents, expires_at)
     VALUES ($1, 'POINT(73.85 18.52)', $2, '{friendship}', now() + make_interval(hours => $3))
     ON CONFLICT (user_id) DO UPDATE SET radius_m = excluded.radius_m`,
    [a, radius, hours],
  );

describe('migrations', () => {
  it('can be run again safely, including by two deploys at once', async () => {
    const count = 'SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations';
    const before = (await owner.query<{ n: number }>(count)).rows[0]?.n;
    await Promise.all([runMigrations(OWNER_URL), runMigrations(OWNER_URL)]);
    expect((await owner.query<{ n: number }>(count)).rows[0]?.n).toBe(before);
  });

  const tables = Object.values(schema).filter((value) => is(value, PgTable));

  it.each(tables.map((t) => [getTableConfig(t).name, t] as const))(
    'Drizzle definition of %s matches the database',
    async (name, table) => {
      const { rows } = await owner.query<{ name: string; type: string; required: boolean }>(
        `SELECT attname AS name, format_type(atttypid, atttypmod) AS type, attnotnull AS required
         FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped`,
        [name],
      );
      const normalise = (type: string) =>
        type.toLowerCase().replace('timestamp with time zone', 'timestamptz');
      const defined = getTableConfig(table).columns.map((c) => ({
        name: c.name,
        type: normalise(c.getSQLType()),
        required: c.notNull,
      }));
      const byName = (x: { name: string }, y: { name: string }) => x.name.localeCompare(y.name);
      expect(defined.sort(byName)).toEqual(
        rows.map((r) => ({ ...r, type: normalise(r.type) })).sort(byName),
      );
    },
  );
});

describe('location data', () => {
  it('is kept in an unlogged table', async () => {
    const { rows } = await app.query(
      `SELECT relpersistence FROM pg_class WHERE oid = 'active_sessions'::regclass`,
    );
    expect(rows).toEqual([{ relpersistence: 'u' }]);
  });

  it('allows exactly the radii in the contract', async () => {
    for (const radius of NEARBY_RADII_M) await startSession(radius);
    await expect(startSession(100)).rejects.toThrow(/radius_m/);
  });

  it('cannot outlive four hours', async () => {
    await expect(startSession(250, 5)).rejects.toThrow(/check constraint/);
  });

  it('round-trips a cell centre through Drizzle', async () => {
    const db = drizzle(app, { schema });
    const cellCenter = { lat: 18.536277, lng: 73.894102 };
    await db.insert(schema.activeSessions).values({
      userId: a,
      cellCenter,
      radiusM: 500,
      intents: ['dating', 'friendship'],
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const [row] = await db
      .select()
      .from(schema.activeSessions)
      .where(eq(schema.activeSessions.userId, a));
    expect(row).toMatchObject({ cellCenter, intents: ['dating', 'friendship'] });
  });
});

describe('integrity rules', () => {
  it('rejects duplicate and self swipes', async () => {
    const swipe = (to: string) => app.query(`INSERT INTO swipes VALUES ($1, $2, 'like')`, [a, to]);
    await swipe(b);
    await expect(swipe(b)).rejects.toThrow(/duplicate key/);
    await expect(swipe(a)).rejects.toThrow(/check constraint/);
  });

  it('stores one match per pair, whoever liked first', async () => {
    const match = (x: string, y: string) =>
      app.query(
        `INSERT INTO matches (user_a, user_b, shared_intents) VALUES ($1, $2, '{dating}')`,
        [x, y],
      );
    const [low, high] = [a, b].sort() as [string, string];
    await match(low, high);
    await expect(match(low, high)).rejects.toThrow(/duplicate key/);
    await expect(match(high, low)).rejects.toThrow(/check constraint/);
  });

  it('does not accept age preferences below 18', async () => {
    await expect(
      app.query(
        `INSERT INTO user_preferences (user_id, intents, interested_in, age_min)
         VALUES ($1, '{dating}', '{man}', 17)`,
        [a],
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it('will not mark an account deleted while it still holds personal data', async () => {
    await expect(
      app.query(`UPDATE users SET status = 'deleted', deleted_at = now() WHERE id = $1`, [a]),
    ).rejects.toThrow(/users_deleted_is_scrubbed/);
  });
});

describe('photos', () => {
  const addPhoto = (key: string, position: number) =>
    app.query(`INSERT INTO user_photos (user_id, storage_key, position) VALUES ($1, $2, $3)`, [
      a,
      key,
      position,
    ]);
  const queued = async () =>
    (await app.query<{ key: string }>('SELECT storage_key AS key FROM photo_erasures ORDER BY 1'))
      .rows;
  beforeEach(async () => {
    await owner.query('TRUNCATE photo_erasures');
    await addPhoto('one', 0);
    await addPhoto('two', 1);
  });

  it('cannot be approved before processing, or rejected without a reason', async () => {
    const set = (change: string) =>
      app.query(`UPDATE user_photos SET ${change} WHERE position = 0`);
    await expect(set(`status = 'approved'`)).rejects.toThrow(/approved_is_processed/);
    await expect(set(`status = 'rejected'`)).rejects.toThrow(/rejection_has_reason/);
    await set(`status = 'approved', processed_at = now()`);
  });

  it('queue their files for erasure when removed, alone or with the account', async () => {
    await app.query(`DELETE FROM user_photos WHERE storage_key = 'one'`);
    expect(await queued()).toEqual([{ key: 'one' }]);
    await app.query('DELETE FROM users WHERE id = $1', [a]);
    expect(await queued()).toEqual([{ key: 'one' }, { key: 'two' }]);
  });

  it('are not queued when the removal is rolled back', async () => {
    const client = await app.connect();
    await client.query('BEGIN');
    await client.query('DELETE FROM user_photos');
    await client.query('ROLLBACK');
    client.release();
    expect(await queued()).toEqual([]);
  });

  it('can be reordered in one statement', async () => {
    await app.query(
      'BEGIN; SET CONSTRAINTS ALL DEFERRED; UPDATE user_photos SET position = 1 - position; COMMIT',
    );
    const { rows } = await app.query(
      'SELECT storage_key AS key FROM user_photos ORDER BY position',
    );
    expect(rows).toEqual([{ key: 'two' }, { key: 'one' }]);
  });
});

describe('moderation trail', () => {
  let reportId: string;
  beforeEach(async () => {
    const { rows } = await app.query<{ id: string }>(
      `INSERT INTO reports (reporter_id, reported_id, reason) VALUES ($1, $2, 'harassment')
       RETURNING id`,
      [a, b],
    );
    reportId = (rows[0] as { id: string }).id;
  });

  it('records every status change automatically', async () => {
    await app.query(`UPDATE reports SET status = 'in_review' WHERE id = $1`, [reportId]);
    await app.query(`UPDATE reports SET details = 'unrelated edit' WHERE id = $1`, [reportId]);
    const { rows } = await app.query(
      `SELECT from_status, to_status FROM report_events WHERE report_id = $1 ORDER BY id`,
      [reportId],
    );
    expect(rows).toEqual([
      { from_status: null, to_status: 'open' },
      { from_status: 'open', to_status: 'in_review' },
    ]);
  });

  it('cannot be rewritten by the application', async () => {
    await expect(app.query('DELETE FROM report_events')).rejects.toThrow(/permission denied/);
    await expect(app.query(`UPDATE moderation_actions SET reason = 'x'`)).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe('least privilege', () => {
  beforeAll(async () => {
    const { rows } = await app.query<{ current_user: string }>('SELECT current_user');
    expect(rows[0]?.current_user).toBe('nearby_app');
  });

  it.each(['CREATE TABLE sneaky (id int)', 'DROP TABLE users', 'TRUNCATE users CASCADE'])(
    'the API role cannot run: %s',
    async (statement) => {
      await expect(app.query(statement)).rejects.toThrow(/permission denied|must be owner/);
    },
  );
});
