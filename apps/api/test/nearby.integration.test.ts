import { readFile } from 'node:fs/promises';
import {
  type Card,
  consentNoticeSchema,
  type ConsentPurpose,
  deckSchema,
  nearbyStatusSchema,
} from '@nearby/contracts';
import { distanceM, type Position, snapToCell } from '@nearby/geo';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { describeApi } from '../src/app.js';
import { DISCOVERY_QUERY } from '../src/modules/discovery/discovery-query.js';
import { codeOf, type Member, startTestApi, type TestApi } from './helpers.js';

let api: TestApi;
let me: Member;
const lines: string[] = [];
beforeAll(async () => {
  api = await startTestApi(
    { LOG_LEVEL: 'debug' },
    { logStream: { write: (line) => void lines.push(line) } },
  );
});
afterAll(() => api.close());
beforeEach(async () => {
  await api.reset();
  me = await api.member();
});

const HOME = snapToCell({ lat: 18.5362, lng: 73.894 });
/** Metres north and east of a position. */
const offset = ({ lat, lng }: Position, north: number, east = 0): Position => ({
  lat: lat + north / 111_195,
  lng: lng + east / (111_195 * Math.cos((lat * Math.PI) / 180)),
});
const near = (north: number, east = 0) => snapToCell(offset(HOME, north, east));
const START = {
  cell: HOME,
  radiusM: 500,
  intents: ['friendship'],
  durationMinutes: 60,
};
const start = (who = me, change: object = {}) =>
  api.call('put', '/nearby/session', who, { ...START, ...change });
const deckOf = async (who = me, exclude: string[] = []): Promise<Card[]> => {
  const res = await api.call('post', '/nearby/deck', who, { exclude });
  expect(res.status).toBe(200);
  return deckSchema.parse(res.body).items;
};
const sees = async (who: Member, other: Member) =>
  (await deckOf(who)).some((card) => card.id === other.id);
const signals = async () =>
  (await api.db.query<{ kind: string }>('SELECT kind FROM risk_signals')).rows.map((r) => r.kind);

describe('Nearby Mode', () => {
  it('is off by default, starts, and stops without leaving a trace', async () => {
    const status = async () =>
      nearbyStatusSchema.parse((await api.call('get', '/nearby/session', me)).body).session;
    expect(await status()).toBeNull();
    const res = await start();
    expect(res.status).toBe(200);
    const minutes = (Date.parse((res.body as { expiresAt: string }).expiresAt) - Date.now()) / 6e4;
    expect(minutes).toBeCloseTo(60, 0);
    expect(await status()).toMatchObject({ radiusM: 500, intents: ['friendship'] });
    await api.call('delete', '/nearby/session', me).expect(204);
    expect(await status()).toBeNull();
    expect((await api.db.query('SELECT 1 FROM active_sessions')).rowCount).toBe(0);
  });

  it('needs its own consent, and ends when that is withdrawn', async () => {
    await start().expect(200);
    const purpose: ConsentPurpose = 'location_discovery';
    await api.call('delete', `/me/consents/${purpose}`, me).expect(204);
    expect((await api.db.query('SELECT 1 FROM active_sessions')).rowCount).toBe(0);
    expect(codeOf(await start())).toBe('CONSENT_REQUIRED');
    const notice = await api.call('get', `/consent-notice?purpose=${purpose}`, null);
    const { version } = consentNoticeSchema.parse(notice.body);
    await api.call('post', '/me/consents', me, { purpose, noticeVersion: version }).expect(204);
    await start().expect(200);
  });

  it('needs a complete, approved account', async () => {
    const newcomer = await api.signIn('+919876543210');
    await start(newcomer).expect(403);
  });

  it('refuses a real position, and never repeats or logs it', async () => {
    const res = await start(me, { cell: { lat: 18.536912, lng: 73.894837 } });
    expect(codeOf(res)).toBe('INVALID_CELL');
    expect(res.text + lines.join('')).not.toMatch(/18\.53|73\.89/);
  });

  it('refuses mocked positions and impossible travel, noting only the kind', async () => {
    expect(codeOf(await start(me, { mocked: true }))).toBe('LOCATION_REJECTED');
    await start().expect(200);
    await api.db.query(`UPDATE active_sessions SET cell_updated_at = now() - interval '6 minutes'`);
    const delhi = { cell: snapToCell({ lat: 28.61, lng: 77.2 }) };
    expect(codeOf(await api.call('patch', '/nearby/session/cell', me, delhi))).toBe(
      'LOCATION_REJECTED',
    );
    expect(codeOf(await start(me, delhi))).toBe('LOCATION_REJECTED');
    expect(await signals()).toEqual(['mock_location', 'implausible_travel', 'implausible_travel']);
  });

  it('accepts a new cell every five minutes, by either route', async () => {
    const move = (cell: Position) => api.call('patch', '/nearby/session/cell', me, { cell });
    expect(codeOf(await move(HOME))).toBe('NEARBY_INACTIVE');
    await start().expect(200);
    await move(HOME).expect(204);
    expect(codeOf(await move(near(250)))).toBe('RATE_LIMITED');
    expect(codeOf(await start(me, { cell: near(250) }))).toBe('RATE_LIMITED');
    await start(me, { radiusM: 1000 }).expect(200);
    await api.db.query(`UPDATE active_sessions SET cell_updated_at = now() - interval '6 minutes'`);
    await move(near(250)).expect(204);
  });

  it('keeps the wait after switching off, and notices somebody walking along a border', async () => {
    await start().expect(200);
    await api.call('delete', '/nearby/session', me).expect(204);
    expect(codeOf(await start(me, { cell: near(260) }))).toBe('RATE_LIMITED');
    await start().expect(200);
    for (let i = 1; i <= 24; i++) {
      await api.call('delete', '/nearby/session', me).expect(204);
      for (const key of await api.redis.keys('cell:last:*')) await api.redis.hset(key, 'at', 0);
      await start(me, { cell: near(i % 2 === 0 ? 0 : 260) }).expect(200);
    }
    expect(await signals()).toEqual(['edge_crossing']);
  });

  it('goes off with signing out', async () => {
    await start().expect(200);
    await api.call('post', '/auth/logout', me).expect(204);
    expect((await api.db.query('SELECT 1 FROM active_sessions')).rowCount).toBe(0);
  });

  it('limits how many places an account can appear in per day', async () => {
    const statuses = [];
    // Switching off in between, as a scanner would.
    for (let i = 0; i < 41; i++) {
      await api.redis.del(`limit:nearby:start:${me.id}`, ...(await api.redis.keys('cell:last:*')));
      statuses.push((await start(me, { cell: near(i * 260) })).status);
      await api.call('delete', '/nearby/session', me);
    }
    expect(statuses.filter((status) => status === 200)).toHaveLength(40);
    expect(statuses.at(-1)).toBe(422);
    expect(await signals()).toEqual(['too_many_cells']);
  });
});

describe('the deck', () => {
  let other: Member;
  beforeEach(async () => {
    other = await api.member({ name: 'Ravi', gender: 'man' });
    await start().expect(200);
    await start(other).expect(200);
  });

  it('shows a person without anything that says where they are', async () => {
    const [card] = await deckOf();
    expect(card).toMatchObject({
      id: other.id,
      displayName: 'Ravi',
      sharedIntents: ['friendship'],
      distance: 'very_close',
      verified: false,
    });
    expect(card?.photos).toHaveLength(2);
    expect(card?.sharedInterests).toHaveLength(3);
  });

  it('needs Nearby to be on', async () => {
    await api.call('delete', '/nearby/session', me).expect(204);
    expect(codeOf(await api.call('post', '/nearby/deck', me, {}))).toBe('NEARBY_INACTIVE');
  });

  it('leaves out cards the phone already has', async () => {
    expect(await deckOf(me, [other.id])).toEqual([]);
  });

  it.each([
    [0, 'very_close'],
    [400, 'walking_distance'],
    [800, 'wider_area'],
  ])('%i m away is "%s"', async (metres, band) => {
    await api.call('delete', '/nearby/session', other);
    await api.redis.del(...(await api.redis.keys('cell:last:*')));
    await start(other, { cell: near(metres), radiusM: 1000 }).expect(200);
    await start(me, { radiusM: 1000 }).expect(200);
    expect((await deckOf())[0]?.distance).toBe(band);
  });

  /** Each rule, set up on one side, must hide the pair from both. */
  const RULES: [string, () => Promise<unknown>][] = [
    ['one radius is too small', () => start(other, { radiusM: 250 }).then(() => moveOther(400))],
    ['no shared intent', () => start(other, { intents: ['dating'] })],
    ['gender not wanted', () => set('user_preferences', `interested_in = '{man}'`)],
    ['age not wanted', () => set('user_preferences', 'age_min = 40')],
    ['verified people only', () => set('user_preferences', 'visible_to_verified_only = true')],
    ['the account is suspended', () => setStatus('suspended')],
    ['the session has expired', expire],
    ['one blocked the other', () => api.db.query('INSERT INTO blocks VALUES ($1, $2)', ids())],
    [
      'they were matched before',
      () =>
        api.db.query(
          `INSERT INTO matches (user_a, user_b, shared_intents, ended_at, end_reason)
           VALUES ($1, $2, '{friendship}', now(), 'unmatched')`,
          ids().sort(),
        ),
    ],
  ];
  const ids = () => [other.id, me.id];
  const set = (table: string, change: string) =>
    api.db.query(`UPDATE ${table} SET ${change} WHERE user_id = $1`, [other.id]);
  const setStatus = (status: string) =>
    api.db.query('UPDATE users SET status = $2 WHERE id = $1', [other.id, status]);
  const moveOther = (metres: number) => {
    const { lat, lng } = near(metres);
    return set('active_sessions', `cell_center = 'POINT(${lng} ${lat})'`);
  };
  function expire() {
    return set(
      'active_sessions',
      `started_at = now() - interval '2 hours', expires_at = now() - interval '1 second'`,
    );
  }

  it.each(RULES)('hides both from each other when %s', async (_rule, apply) => {
    expect(await sees(me, other)).toBe(true);
    await apply();
    expect(await sees(me, other)).toBe(false);
    const { rows } = await api.db.query<{ on: boolean }>(
      `SELECT expires_at > now() AND u.status = 'active' AS on
       FROM active_sessions s JOIN users u ON u.id = s.user_id WHERE user_id = $1`,
      [other.id],
    );
    if (rows[0]?.on) expect(await sees(other, me)).toBe(false);
  });

  it('leaves out people already swiped, until a pass is 30 days old', async () => {
    const housekeeping = api.housekeeping();
    await api.db.query(`INSERT INTO swipes VALUES ($1, $2, 'pass')`, [me.id, other.id]);
    await housekeeping.run();
    expect(await sees(me, other)).toBe(false);
    await api.db.query(`UPDATE swipes SET created_at = now() - interval '31 days'`);
    await housekeeping.run();
    expect(await sees(me, other)).toBe(true);
  });

  it('never shows a photo that is not approved', async () => {
    await api.db.query(`UPDATE user_photos SET status = 'pending' WHERE position = 0`);
    expect((await deckOf())[0]?.photos).toHaveLength(1);
  });

  it('is limited, to slow scripts down', async () => {
    let status = 200;
    for (let i = 0; i < 31; i++) status = (await api.call('post', '/nearby/deck', me, {})).status;
    expect(status).toBe(429);
  });
});

describe('location privacy', () => {
  it('no response in the whole API has a field for location, birth date or phone', () => {
    const forbidden =
      /^(lat|lng|lon|latitude|longitude|cell.*|coord.*|location|position|metres|meters|distanceM.*|birth.*|phone.*|lastSeen.*|lastActive.*)$/i;
    const found: string[] = [];
    const scan = (node: unknown, path: string): void => {
      if (typeof node !== 'object' || node === null) return;
      for (const [key, value] of Object.entries(node)) {
        if (key === 'properties') {
          for (const name of Object.keys(value as object)) {
            if (forbidden.test(name)) found.push(`${path} ${name}`);
          }
        }
        scan(value, path);
      }
    };
    const { paths } = describeApi(api.app);
    const operations = Object.entries(paths).flatMap(([path, item]) =>
      Object.entries(item as Record<string, { responses?: unknown }>).map(
        ([method, operation]) => [`${method} ${path}`, operation.responses] as const,
      ),
    );
    expect(operations.length).toBeGreaterThan(25);
    // A copy of someone's own data goes to that person only, after a fresh code.
    const own = 'post /v1/me/export';
    expect(operations.map(([name]) => name)).toContain(own);
    for (const [name, responses] of operations) if (name !== own) scan(responses, name);
    expect(found).toEqual([]);
  });

  /**
   * The published attack: move a fake account around and note where the target appears and
   * disappears. Limits are switched off here, so only the grid protects the target.
   */
  it('an attacker who can stand anywhere learns the cell, not the person', async () => {
    const attacker = me;
    const target = await api.member();
    await start(attacker).expect(200);
    await start(target).expect(200);
    const place = (who: Member, { lat, lng }: Position) =>
      api.db.query('UPDATE active_sessions SET cell_center = $2 WHERE user_id = $1', [
        who.id,
        `POINT(${lng} ${lat})`,
      ]);
    const grid: Position[] = [];
    for (let n = -3; n <= 3; n++) for (let e = -3; e <= 3; e++) grid.push(near(n * 250, e * 250));
    const attack = async (position: Position) => {
      await place(target, snapToCell(position));
      const seenFrom: Position[] = [];
      for (const cell of grid) {
        await place(attacker, cell);
        await api.redis.del(`limit:deck:${attacker.id}`);
        if (await sees(attacker, target)) seenFrom.push(cell);
      }
      const mean = (pick: (p: Position) => number) =>
        seenFrom.reduce((sum, p) => sum + pick(p), 0) / seenFrom.length;
      return { lat: mean((p) => p.lat), lng: mean((p) => p.lng) };
    };

    const errors = [];
    const guesses = [];
    // Four corners of one cell.
    for (const [n, e] of [
      [90, 90],
      [-90, 90],
      [90, -90],
      [-90, -90],
    ] as const) {
      const real = offset(HOME, n, e);
      const guess = await attack(real);
      guesses.push(guess);
      errors.push(distanceM(real, guess));
    }
    expect(new Set(guesses.map((g) => JSON.stringify(g))).size).toBe(1);
    expect(Math.min(...errors)).toBeGreaterThan(75);
  });
});

it('benchmarks the query that is really used', async () => {
  const file = new URL('../../../infrastructure/benchmarks/discovery/query.sql', import.meta.url);
  expect((await readFile(file, 'utf8')).replaceAll('\r', '').trim()).toBe(DISCOVERY_QUERY.trim());
});
