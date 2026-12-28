import {
  blocksSchema,
  type Match,
  matchesSchema,
  matchProfileSchema,
  swipeResponseSchema,
} from '@nearby/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ServedDeck } from '../src/modules/discovery/served-deck.js';
import type { Evidence } from '../src/modules/safety/reports.service.js';
import { StorageService } from '../src/storage/storage.service.js';
import { codeOf, type Member, startTestApi, type TestApi } from './helpers.js';

let api: TestApi;
let asha: Member;
let ravi: Member;
beforeAll(async () => {
  api = await startTestApi();
});
afterAll(() => api.close());
beforeEach(async () => {
  await api.reset();
  asha = await api.member({ name: 'Asha' });
  ravi = await api.member({ name: 'Ravi', gender: 'man' });
  await meet(asha, ravi);
});

/** As if each had been shown the other's card. */
async function meet(a: Member, b: Member) {
  const deck = api.app.get(ServedDeck);
  await deck.add(a.id, [{ id: b.id, sharedIntents: ['friendship'] }]);
  await deck.add(b.id, [{ id: a.id, sharedIntents: ['friendship'] }]);
}
const swipe = (who: Member, target: Member, direction = 'like') =>
  api.call('post', '/swipes', who, { targetId: target.id, direction });
const matchOf = async (who: Member, target: Member) => {
  const res = await swipe(who, target);
  expect(res.status).toBe(200);
  return swipeResponseSchema.parse(res.body).match;
};
const list = async (who: Member) =>
  matchesSchema.parse((await api.call('get', '/matches', who)).body).items;
const count = async (table: string, where = 'true') =>
  (await api.db.query(`SELECT 1 FROM ${table} WHERE ${where}`)).rowCount;
async function match(): Promise<Match> {
  await matchOf(asha, ravi);
  return (await matchOf(ravi, asha)) as Match;
}

describe('swiping', () => {
  it('matches only when both like, and tells nobody about a one-sided like', async () => {
    expect(await matchOf(asha, ravi)).toBeNull();
    expect(await list(ravi)).toEqual([]);
    const made = await matchOf(ravi, asha);
    expect(made).toMatchObject({
      person: { id: asha.id, displayName: 'Asha', age: 28 },
      sharedIntents: ['friendship'],
    });
    expect((await list(asha))[0]).toMatchObject({ id: made?.id, person: { displayName: 'Ravi' } });
  });

  it('accepts only people from the deck', async () => {
    const stranger = await api.member();
    expect(codeOf(await swipe(asha, stranger))).toBe('NOT_FOUND');
    expect(codeOf(await swipe(asha, asha))).toBe('NOT_FOUND');
    expect(await count('swipes')).toBe(0);
  });

  it('keeps the first answer, and repeating a like returns the same match', async () => {
    const made = await match();
    expect((await matchOf(ravi, asha))?.id).toBe(made.id);
    await swipe(ravi, asha, 'pass').expect(200);
    expect(await count('swipes', `direction = 'like'`)).toBe(2);
    expect(await count('matches')).toBe(1);
  });

  it('does not match after a pass', async () => {
    await swipe(asha, ravi, 'pass').expect(200);
    expect(await matchOf(ravi, asha)).toBeNull();
  });

  it('answers the same for blocked, suspended and unknown people', async () => {
    const answers = [];
    for (const change of [
      `INSERT INTO blocks VALUES ('${ravi.id}', '${asha.id}')`,
      `DELETE FROM blocks; UPDATE users SET status = 'suspended' WHERE id = '${ravi.id}'`,
    ]) {
      await api.db.query(change);
      const res = await swipe(asha, ravi);
      const { error } = res.body as { error: { code: string; message: string } };
      answers.push([res.status, error.code, error.message]);
    }
    const res = await swipe(asha, await api.member());
    const { error } = res.body as { error: { code: string; message: string } };
    answers.push([res.status, error.code, error.message]);
    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
  });

  it('allows 100 likes a day, and passes without limit', async () => {
    await api.redis.set(`limit:like:${asha.id}`, 100, 'EX', 60);
    await swipe(asha, ravi).expect(429);
    await swipe(asha, ravi, 'pass').expect(200);
  });
});

describe('at the same moment', () => {
  const pairs = async (n: number) => {
    const made: [Member, Member][] = [];
    for (let i = 0; i < n; i++) {
      const couple: [Member, Member] = [await api.member(), await api.member()];
      await meet(...couple);
      made.push(couple);
    }
    return made;
  };

  it('two likes always make exactly one match', async () => {
    const couples = await pairs(20);
    const results = await Promise.all(
      couples.flatMap(([a, b]) => [swipe(a, b), swipe(b, a), swipe(a, b)]),
    );
    expect(results.every((res) => res.status === 200)).toBe(true);
    expect(await count('matches')).toBe(20);
    expect(await count('conversations')).toBe(20);
    expect(await count('conversation_members')).toBe(40);
  });

  it('a block always wins against a like', async () => {
    const couples = await pairs(20);
    for (const [a, b] of couples) await swipe(a, b).expect(200);
    await Promise.all(
      couples.flatMap(([a, b]) => [swipe(b, a), api.call('post', '/blocks', a, { userId: b.id })]),
    );
    expect(await count('matches', 'ended_at IS NULL')).toBe(0);
    expect(await count('conversations', 'closed_at IS NULL')).toBe(0);
    expect(await count('blocks')).toBe(20);
  });
});

describe('matches', () => {
  it('show the full profile to the two people only', async () => {
    const { id } = await match();
    const res = await api.call('get', `/matches/${id}/profile`, asha);
    expect(matchProfileSchema.parse(res.body)).toMatchObject({ displayName: 'Ravi' });
    const outsider = await api.member();
    await api.call('get', `/matches/${id}/profile`, outsider).expect(404);
    await api.call('delete', `/matches/${id}`, outsider).expect(404);
  });

  it('end for both on unmatch, and cannot start again', async () => {
    const { id } = await match();
    await api.call('delete', `/matches/${id}`, asha).expect(204);
    expect([await list(asha), await list(ravi)]).toEqual([[], []]);
    expect(await count('conversations', 'closed_at IS NOT NULL')).toBe(1);
    await api.call('delete', `/matches/${id}`, ravi).expect(404);
    expect(await matchOf(ravi, asha)).toBeNull();
  });

  it('hide people who are suspended or leaving', async () => {
    await match();
    await api.db.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [ravi.id]);
    expect(await list(asha)).toEqual([]);
  });

  it('come in pages without gaps or repeats', async () => {
    await api.db.query(
      `WITH people AS (
         INSERT INTO users (phone_e164, phone_hmac, birth_date, status)
         SELECT '+9197' || lpad(n::text, 8, '0'), '\\x00', '1999-01-01', 'active'
         FROM generate_series(1, 65) n RETURNING id
       ), p AS (INSERT INTO user_profiles (user_id, display_name, gender)
                SELECT id, 'Someone', 'man' FROM people),
       w AS (INSERT INTO user_preferences (user_id, intents, interested_in)
             SELECT id, '{friendship}', '{woman}' FROM people),
       m AS (INSERT INTO matches (user_a, user_b, shared_intents)
             SELECT least(id, $1), greatest(id, $1), '{friendship}' FROM people RETURNING id),
       c AS (INSERT INTO conversations (match_id) SELECT id FROM m RETURNING id)
       INSERT INTO conversation_members (conversation_id, user_id) SELECT id, $1 FROM c`,
      [asha.id],
    );
    const seen: string[] = [];
    let cursor: string | null = '';
    while (cursor !== null) {
      const query: string = cursor ? `?cursor=${cursor}` : '';
      const page = matchesSchema.parse((await api.call('get', `/matches${query}`, asha)).body);
      seen.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
    }
    expect(seen).toHaveLength(65);
    expect(new Set(seen).size).toBe(65);
    await api.call('get', '/matches?cursor=nonsense', asha).expect(400);
  });
});

describe('blocking', () => {
  const block = (who: Member, userId: string) => api.call('post', '/blocks', who, { userId });

  it('ends the match, and can be undone without bringing it back', async () => {
    await match();
    await block(asha, ravi.id).expect(204);
    await block(asha, ravi.id).expect(204);
    expect(await list(ravi)).toEqual([]);
    const blocked = blocksSchema.parse((await api.call('get', '/blocks', asha)).body).items;
    expect(blocked).toMatchObject([{ userId: ravi.id, displayName: 'Ravi' }]);
    expect(blocksSchema.parse((await api.call('get', '/blocks', ravi)).body).items).toEqual([]);

    await api.call('delete', `/blocks/${ravi.id}`, asha).expect(204);
    expect(await count('blocks')).toBe(0);
    expect(await list(asha)).toEqual([]);
  });

  it('keeps the name as it was, and gives none for somebody never met', async () => {
    const stranger = await api.member({ name: 'Meera' });
    await match();
    await block(asha, ravi.id).expect(204);
    await block(asha, stranger.id).expect(204);
    await api.db.query(`UPDATE user_profiles SET display_name = 'Renamed'`);
    const { items } = blocksSchema.parse((await api.call('get', '/blocks', asha)).body);
    expect(items.map((item) => item.displayName).sort()).toEqual(['Ravi', 'Someone you blocked']);
  });

  it('does not reveal whether an account exists', async () => {
    await block(asha, '0197a1b2-7c3d-7e4f-8a5b-6c7d8e9f0a1b').expect(204);
    await block(asha, asha.id).expect(204);
    expect(await count('blocks')).toBe(0);
  });
});

describe('reporting', () => {
  const report = (who: Member, target: Member, change: object = {}) =>
    api.call('post', '/reports', who, {
      userId: target.id,
      reason: 'harassment',
      details: 'Rude messages',
      block: true,
      ...change,
    });
  const evidence = async () =>
    (await api.db.query<{ evidence: Evidence }>('SELECT evidence FROM reports')).rows[0]
      ?.evidence as Evidence;

  it('keeps the evidence, whatever is deleted afterwards', async () => {
    const storage = api.app.get(StorageService);
    const { rows } = await api.db.query<{ key: string }>(
      'SELECT storage_key AS key FROM user_photos WHERE user_id = $1 ORDER BY position',
      [ravi.id],
    );
    for (const { key } of rows) {
      await storage.write('photos', `${key}/large.jpg`, Buffer.from('photo'), 'image/jpeg');
    }
    const { conversationId } = await match();
    await api.db.query(
      `INSERT INTO messages (conversation_id, seq, sender_id, client_message_id, body)
       VALUES ($1, 1, $2, gen_random_uuid(), 'hello'), ($1, 2, $3, gen_random_uuid(), 'go away')`,
      [conversationId, asha.id, ravi.id],
    );
    await report(asha, ravi).expect(204);
    expect(await list(asha)).toEqual([]);
    expect(await count('blocks')).toBe(1);

    await api.db.query('DELETE FROM user_photos; DELETE FROM matches; DELETE FROM user_profiles');
    const kept = await evidence();
    expect(kept.profile.displayName).toBe('Ravi');
    expect(kept.messages.map((m) => [m.fromReporter, m.body])).toEqual([
      [true, 'hello'],
      [false, 'go away'],
    ]);
    expect(kept.photos).toHaveLength(2);
    expect(await storage.size('photos', kept.photos[0] as string)).toBe(5);
    await storage.erase('photos', kept.photos);
  });

  it('works from a card, without blocking, and when files are missing', async () => {
    await report(asha, ravi, { block: false }).expect(204);
    expect(await count('blocks')).toBe(0);
    expect(await count('reports', `status = 'open' AND policy_version IS NOT NULL`)).toBe(1);
  });

  it('needs to have met the person', async () => {
    expect(codeOf(await report(asha, await api.member()))).toBe('NOT_FOUND');
  });

  it('never refuses because of the number, but marks it', async () => {
    await api.redis.set(`limit:report:${asha.id}`, 20, 'EX', 60);
    await report(asha, ravi).expect(204);
    expect((await evidence()).frequentReporter).toBe(true);
  });
});
