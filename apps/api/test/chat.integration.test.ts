import { randomUUID } from 'node:crypto';
import {
  type Message,
  matchesSchema,
  matchSchema,
  messageSchema,
  messagesSchema,
  notificationsSchema,
  REALTIME_PATH,
  settingsSchema,
  UNANSWERED_MAX,
} from '@nearby/contracts';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockPair } from '../src/database/pair-lock.js';
import { DB, type Database } from '../src/database/database.module.js';
import { Housekeeping } from '../src/maintenance/housekeeping.js';
import { BlocksService } from '../src/modules/safety/blocks.service.js';
import { MatchesService } from '../src/modules/matches/matches.service.js';
import type { PushJob } from '../src/modules/notifications/push-queue.js';
import { type Push, PushSender } from '../src/modules/notifications/push-sender.js';
import { PushWorker } from '../src/modules/notifications/push-worker.js';
import { startWorker } from '../src/start-worker.js';
import { testEnv } from './env.js';
import { codeOf, type Member, startTestApi, type TestApi } from './helpers.js';

let api: TestApi;
/** A second copy of the API, as behind a load balancer. */
let other: TestApi;
let worker: Awaited<ReturnType<typeof startWorker>>;
let asha: Member;
let ravi: Member;
let conversationId: string;
let matchId: string;
const sockets: Socket[] = [];

beforeAll(async () => {
  [api, other, worker] = await Promise.all([startTestApi(), startTestApi(), startWorker(testEnv)]);
});
afterAll(() => Promise.all([api.close(), other.close(), worker.close()]));
beforeEach(async () => {
  await api.reset();
  asha = await api.member({ name: 'Asha' });
  ravi = await api.member({ name: 'Ravi', gender: 'man' });
  matchId = await match(asha, ravi);
  conversationId = await conversationOf(asha);
});
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.disconnect();
});

async function match(a: Member, b: Member): Promise<string> {
  const id = await api.app.get<Database>(DB).transaction(async (tx) => {
    await lockPair(tx, a.id, b.id);
    return api.app.get(MatchesService).create(tx, a.id, b.id, ['friendship']);
  });
  if (!id) throw new Error('No match');
  return id;
}
const list = async (who: Member) =>
  matchesSchema.parse((await api.call('get', '/matches', who)).body).items;
const conversationOf = async (who: Member) => (await list(who))[0]?.conversationId ?? '';
const post = (who: Member, body: string, clientMessageId: string = randomUUID(), at = api) =>
  at.call('post', `/conversations/${conversationId}/messages`, who, { clientMessageId, body });
const send = async (who: Member, body: string) => {
  const res = await post(who, body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return messageSchema.parse(res.body);
};
const read = async (who: Member, query = '') => {
  const res = await api.call('get', `/conversations/${conversationId}/messages${query}`, who);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return messagesSchema.parse(res.body);
};
const markRead = (who: Member, seq: number) =>
  api.call('post', `/conversations/${conversationId}/read`, who, { seq });
/** Many messages at once, past the limits that a person has. */
const fill = (count: number) =>
  api.db.query(
    `WITH m AS (INSERT INTO messages (conversation_id, seq, sender_id, client_message_id, body)
       SELECT $1, n, CASE WHEN n % 2 = 0 THEN $2::uuid ELSE $3::uuid END, gen_random_uuid(), 'm' || n
       FROM generate_series(1, $4::int) n)
     UPDATE conversations SET last_seq = $4, last_message_at = now() WHERE id = $1`,
    [conversationId, asha.id, ravi.id, count],
  );

type Heard = [event: string, payload: Record<string, unknown>];
/** A phone's socket and everything it hears. */
function connect(who: { token: string }, at = api) {
  const address = at.server.address();
  const port = typeof address === 'object' ? address?.port : undefined;
  const socket = io(`http://127.0.0.1:${port}`, {
    path: REALTIME_PATH,
    transports: ['websocket'],
    auth: { token: who.token },
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  const heard: Heard[] = [];
  socket.onAny((event: string, payload: Record<string, unknown>) => heard.push([event, payload]));
  const of = (event: string) => heard.filter(([name]) => name === event).map(([, data]) => data);
  const opened = new Promise<string>((resolve) => {
    socket.on('connect', () => {
      resolve('open');
    });
    socket.on('connect_error', (error) => {
      resolve(error.message);
    });
  });
  return { socket, of, opened };
}
const hears = (phone: ReturnType<typeof connect>, event: string, times = 1) =>
  vi.waitFor(
    () => {
      expect(phone.of(event)).toHaveLength(times);
    },
    { timeout: 5_000, interval: 20 },
  );

describe('messages', () => {
  it('arrive in order, with the sender and an exact time', async () => {
    const first = await send(asha, '  Chai?  ');
    const second = await send(ravi, 'Yes!');
    expect(first).toMatchObject({ seq: 1, senderId: asha.id, body: 'Chai?' });
    expect((await read(ravi)).items).toEqual([first, second]);
  });

  it('are saved once, however often the phone repeats them', async () => {
    const id = randomUUID();
    const answers = await Promise.all(Array.from({ length: 8 }, () => post(asha, 'Hello', id)));
    expect(new Set(answers.map((res) => (res.body as Message).seq))).toEqual(new Set([1]));
    expect((await read(ravi)).items).toHaveLength(1);
  });

  it('get numbers without gaps when both write at once', async () => {
    await Promise.all(
      [asha, ravi].flatMap((who) => ['a', 'b', 'c'].map((body) => send(who, body))),
    );
    expect((await read(asha)).items.map((message) => message.seq)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('come in pages, backwards for history and forwards to catch up', async () => {
    await fill(120);
    const latest = await read(asha);
    expect([latest.items[0]?.seq, latest.items.at(-1)?.seq, latest.hasMore]).toEqual([
      71,
      120,
      true,
    ]);
    const oldest = await read(asha, '?beforeSeq=21');
    expect([oldest.items[0]?.seq, oldest.items.length, oldest.hasMore]).toEqual([1, 20, false]);
    const missed = await read(asha, '?afterSeq=30');
    expect([missed.items[0]?.seq, missed.items.at(-1)?.seq, missed.hasMore]).toEqual([
      31,
      80,
      true,
    ]);
    const both = await api.call(
      'get',
      `/conversations/${conversationId}/messages?afterSeq=1&beforeSeq=9`,
      asha,
    );
    expect(codeOf(both)).toBe('VALIDATION_FAILED');
  });

  it('are refused when empty, too long or not text', async () => {
    for (const body of ['', '   ', 'x'.repeat(2001), 'a\u0000b']) {
      expect(codeOf(await post(asha, body))).toBe('VALIDATION_FAILED');
    }
  });

  it('stop after five without a reply, until there is one', async () => {
    for (let i = 0; i < UNANSWERED_MAX; i++) await send(asha, `Hi ${i}`);
    expect(codeOf(await post(asha, 'Hello?'))).toBe('WAITING_FOR_REPLY');
    // The refused one left no gap.
    expect((await send(ravi, 'Hi!')).seq).toBe(UNANSWERED_MAX + 1);
    await send(asha, 'There you are');
  });

  it('are limited per minute', async () => {
    await send(ravi, 'Hi');
    for (let i = 0; i < 30; i++) await send(asha, `Hi ${i}`);
    expect(codeOf(await post(asha, 'One more'))).toBe('RATE_LIMITED');
  });
});

describe('who may read and write', () => {
  it('is only the two people', async () => {
    const stranger = await api.member();
    await send(asha, 'Private');
    const attempts = [
      api.call('get', `/conversations/${conversationId}/messages`, stranger),
      post(stranger, 'Hello'),
      api.call('post', `/conversations/${conversationId}/read`, stranger, { seq: 1 }),
      api.call('get', `/matches/${matchId}`, stranger),
    ];
    for (const res of await Promise.all(attempts)) expect(codeOf(res)).toBe('NOT_FOUND');
    expect((await read(ravi)).items).toHaveLength(1);
  });

  it.each([
    ['unmatching', () => api.call('delete', `/matches/${matchId}`, ravi)],
    ['blocking', () => api.call('post', '/blocks', ravi, { userId: asha.id })],
    [
      'the other account being suspended',
      () => api.db.query(`UPDATE users SET status = 'suspended' WHERE id = $1`, [ravi.id]),
    ],
  ])('ends with %s', async (_, end) => {
    await send(asha, 'Hi');
    await end();
    expect(codeOf(await post(asha, 'Still there?'))).toBe('NOT_FOUND');
    const res = await api.call('get', `/conversations/${conversationId}/messages`, asha);
    expect(codeOf(res)).toBe('NOT_FOUND');
  });

  it('never lets a message in after a block, whichever comes first', async () => {
    for (let round = 0; round < 10; round++) {
      const a = await api.member();
      const b = await api.member();
      await match(a, b);
      const id = await conversationOf(a);
      const path = `/conversations/${id}/messages`;
      const [sent] = await Promise.all([
        api.call('post', path, a, { clientMessageId: randomUUID(), body: 'Hi' }),
        api.app.get(BlocksService).block(b.id, a.id),
      ]);
      expect([200, 404]).toContain(sent.status);
      const { rows } = await api.db.query<{ late: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id
         WHERE c.id = $1 AND c.closed_at IS NULL) AS late`,
        [id],
      );
      expect(rows[0]?.late).toBe(false);
      const later = { clientMessageId: randomUUID(), body: 'Again' };
      expect((await api.call('post', path, a, later)).status).toBe(404);
    }
  });
});

describe('the list of matches', () => {
  it('shows the last message and how many are unread', async () => {
    await send(ravi, 'One');
    await send(ravi, 'Two');
    expect((await list(asha))[0]).toMatchObject({ unread: 2, lastMessage: { body: 'Two' } });
    expect((await list(ravi))[0]).toMatchObject({ unread: 0 });
    await markRead(asha, 1).expect(204);
    expect((await list(asha))[0]?.unread).toBe(1);
    // Going back, or past the end, does nothing wrong.
    await markRead(asha, 99).expect(204);
    await markRead(asha, 1).expect(204);
    await send(ravi, 'Three');
    expect((await list(asha))[0]?.unread).toBe(1);
  });

  it('puts the latest activity first', async () => {
    const meera = await api.member({ name: 'Meera' });
    await match(asha, meera);
    expect((await list(asha)).map((item) => item.person.displayName)).toEqual(['Meera', 'Ravi']);
    await send(ravi, 'Hi');
    expect((await list(asha)).map((item) => item.person.displayName)).toEqual(['Ravi', 'Meera']);
    const one = await api.call('get', `/matches/${matchId}`, asha);
    expect(matchSchema.parse(one.body)).toMatchObject({ id: matchId, unread: 1 });
  });
});

describe('the socket', () => {
  it('refuses anyone who is not signed in or not active', async () => {
    const newcomer = await api.signIn('+919812345678');
    expect(await connect({ token: 'nonsense' }).opened).toBe('UNAUTHENTICATED');
    expect(await connect(newcomer).opened).toBe('FORBIDDEN');
  });

  it('delivers to both people, also through another instance', async () => {
    const [mine, theirs] = [connect(asha), connect(ravi, other)];
    expect(await Promise.all([mine.opened, theirs.opened])).toEqual(['open', 'open']);
    const message = await send(asha, 'Hello');
    await Promise.all([hears(mine, 'message:new'), hears(theirs, 'message:new')]);
    expect(theirs.of('message:new')).toEqual([message]);

    await markRead(ravi, 1);
    await hears(mine, 'conversation:read');
    expect(mine.of('conversation:read')).toEqual([{ conversationId, userId: ravi.id, seq: 1 }]);
    theirs.socket.emit('typing', { conversationId });
    await hears(mine, 'typing');
  });

  it('tells nobody else anything', async () => {
    const stranger = await api.member();
    const [listener, theirs] = [connect(stranger), connect(ravi)];
    await Promise.all([listener.opened, theirs.opened]);
    listener.socket.emit('typing', { conversationId });
    await send(asha, 'Private');
    await hears(theirs, 'message:new');
    expect(theirs.of('typing')).toEqual([]);
    expect(listener.of('message:new')).toEqual([]);
  });

  it('loses and repeats nothing while the connection keeps breaking', async () => {
    await send(ravi, 'Start');
    await send(asha, 'Go');
    const seen = new Map<number, Message>([]);
    let last = 0;
    // What the app does: catch up on every connection, and ignore what it already has.
    const take = (message: Message) => {
      if (seen.has(message.seq)) expect(seen.get(message.seq)).toEqual(message);
      seen.set(message.seq, message);
    };
    const catchUp = async () => {
      const page = await read(ravi, `?afterSeq=${last}`);
      page.items.forEach(take);
      last = page.items.at(-1)?.seq ?? last;
    };
    const writing = (async () => {
      for (let i = 0; i < 25; i++) {
        const id = randomUUID();
        await post(asha, `Message ${i}`, id);
        // Every third answer is "lost", so the phone sends the same message again.
        if (i % 3 === 0) await post(asha, `Message ${i}`, id, other);
      }
    })();
    for (let cut = 0; cut < 12; cut++) {
      const phone = connect(ravi, cut % 2 ? api : other);
      phone.socket.on('message:new', take);
      await phone.opened;
      await catchUp();
      await new Promise((resolve) => setTimeout(resolve, 15));
      phone.socket.disconnect();
    }
    await writing;
    await catchUp();
    const all = [...seen.values()].sort((a, b) => a.seq - b.seq);
    expect(all.map((message) => message.seq)).toEqual(all.map((_, i) => i + 1));
    expect(all.slice(2).map((message) => message.body)).toEqual(
      // Repeats count towards 30 a minute, so the last few may have been refused.
      Array.from({ length: all.length - 2 }, (_, i) => `Message ${i}`),
    );
    expect(all.length).toBeGreaterThan(20);
  });

  it('closes at once when the device is signed out', async () => {
    const phone = connect(asha);
    await phone.opened;
    await api.call('post', '/auth/logout', asha).expect(204);
    await vi.waitFor(() => {
      expect(phone.socket.connected).toBe(false);
    });
    expect(await connect(asha).opened).toBe('UNAUTHENTICATED');
  });

  it('says when a match begins and ends', async () => {
    const phone = connect(ravi);
    await phone.opened;
    await api.call('delete', `/matches/${matchId}`, asha).expect(204);
    await hears(phone, 'match:ended');
    expect(phone.of('match:ended')).toEqual([{ matchId }]);
  });
});

describe('online status and read receipts', () => {
  const hide = (who: Member, change: object) =>
    api.call('patch', '/me/settings', who, change).expect(200);

  it('show to a match who shows theirs too', async () => {
    const watching = connect(asha);
    await watching.opened;
    expect((await list(asha))[0]?.person.online).toBe(false);
    await connect(ravi).opened;
    await hears(watching, 'presence');
    expect(watching.of('presence')).toEqual([{ userId: ravi.id, online: true }]);
    expect((await list(asha))[0]?.person.online).toBe(true);
  });

  it.each([
    ['the person', () => ravi],
    ['the one looking', () => asha],
  ])('stay hidden when %s hides them', async (_, who) => {
    await hide(who(), { showOnlineStatus: false, sendReadReceipts: false });
    const watching = connect(asha);
    await watching.opened;
    await connect(ravi).opened;
    await send(asha, 'Hi');
    await hears(watching, 'message:new');
    await markRead(ravi, 1);
    expect((await list(asha))[0]?.person.online).toBeNull();
    expect((await read(asha)).otherReadSeq).toBeNull();
    expect(watching.of('presence')).toEqual([]);
    expect(watching.of('conversation:read')).toEqual([]);
  });

  it('change one at a time', async () => {
    const res = await hide(asha, { notifyMessages: false });
    expect(settingsSchema.parse(res.body)).toEqual({
      showOnlineStatus: true,
      sendReadReceipts: true,
      notifyMatches: true,
      notifyMessages: false,
      notifySessionExpiry: true,
    });
  });
});

describe('push and notifications', () => {
  let pushes: Push[];
  beforeEach(async () => {
    pushes = [];
    vi.spyOn(worker.get(PushSender), 'send').mockImplementation((push) => {
      pushes.push(push);
      return Promise.resolve(!push.token.startsWith('gone'));
    });
    await register(ravi, 'phone-r');
  });
  const register = (who: Member, token: string) =>
    api.call('put', '/push-token', who, { token, platform: 'android' }).expect(204);
  const handle = (job: Partial<PushJob> = {}) =>
    worker.get(PushWorker).handle({ userId: ravi.id, kind: 'message', matchId, seq: 1, ...job });
  const arrives = (count: number) =>
    vi.waitFor(() => {
      expect(pushes).toHaveLength(count);
    });

  it('tells someone who is away, without saying who or what', async () => {
    await send(asha, 'Meet at the secret place');
    await arrives(1);
    expect(pushes[0]).toEqual({
      token: 'phone-r',
      platform: 'android',
      text: 'New message',
      data: { kind: 'message', matchId },
    });
  });

  it('stays quiet when read, switched off, unmatched or already on screen', async () => {
    await api.db.query('DELETE FROM push_tokens');
    await send(asha, 'Hi');
    await register(ravi, 'phone-r');
    await handle();
    await arrives(1);
    const settings = (change: object) =>
      api.call('patch', '/me/settings', ravi, change).expect(200);
    await settings({ notifyMessages: false });
    await handle();
    await settings({ notifyMessages: true });
    const phone = connect(ravi);
    await phone.opened;
    await vi.waitFor(async () => {
      expect((await list(asha))[0]?.person.online).toBe(true);
    });
    await handle();
    phone.socket.disconnect();
    await vi.waitFor(async () => {
      expect((await list(asha))[0]?.person.online).toBe(false);
    });
    await markRead(ravi, 1).expect(204);
    await handle();
    await api.call('delete', `/matches/${matchId}`, asha).expect(204);
    await handle({ seq: 2 });
    expect(pushes).toHaveLength(1);
  });

  it('belongs to the device: a token moves with the phone and dies with it', async () => {
    await register(asha, 'phone-r');
    await handle({ kind: 'match' });
    expect(pushes).toEqual([]);
    await register(ravi, 'gone-1');
    await handle({ kind: 'match' });
    await handle({ kind: 'match' });
    expect(pushes).toHaveLength(1);
    await register(ravi, 'phone-r2');
    await api.call('post', '/auth/logout', ravi).expect(204);
    await handle({ kind: 'match' });
    expect(pushes).toHaveLength(1);
  });

  it('warns once before Nearby ends, and says when it has', async () => {
    const phone = connect(asha);
    await phone.opened;
    const session = (id: string, left: string) =>
      api.db.query(
        `INSERT INTO active_sessions
           (user_id, cell_center, radius_m, intents, started_at, expires_at)
         VALUES ($1, 'POINT(73.9 18.5)', 500, '{friendship}', now() - interval '1 hour',
                 now() + $2::interval)`,
        [id, left],
      );
    await session(ravi.id, '9 minutes');
    await session(asha.id, '-1 minute');
    const housekeeping = worker.get(Housekeeping);
    await housekeeping.run();
    await housekeeping.run();
    await hears(phone, 'nearby:expired');
    await arrives(1);
    expect(pushes[0]?.text).toBe('Nearby switches off in a few minutes');
  });

  it('keeps a list of matches, without those that ended', async () => {
    const meera = await api.member({ name: 'Meera' });
    const second = await match(meera, ravi);
    await api.db.query(
      `INSERT INTO notifications (user_id, type, payload)
       SELECT $1, 'match', jsonb_build_object('matchId', id) FROM unnest($2::uuid[]) id`,
      [ravi.id, [matchId, second]],
    );
    const mine = async () =>
      notificationsSchema.parse((await api.call('get', '/notifications', ravi)).body);
    expect(await mine()).toMatchObject({ unread: 2 });
    await api.call('post', '/notifications/read', ravi).expect(204);
    await api.call('delete', `/matches/${matchId}`, ravi).expect(204);
    expect(await mine()).toMatchObject({ unread: 0, items: [{ type: 'match', matchId: second }] });
  });
});
