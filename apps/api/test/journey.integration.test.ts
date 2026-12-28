import { randomUUID } from 'node:crypto';
import {
  type Card,
  consentNoticeSchema,
  deckSchema,
  exportSchema,
  interestsSchema,
  matchesSchema,
  matchSchema,
  meSchema,
  messageSchema,
  messagesSchema,
  myPhotosSchema,
  photoQueueSchema,
  photoUploadSchema,
  REALTIME_PATH,
  reportQueueSchema,
  signInCodeSchema,
  tokensSchema,
} from '@nearby/contracts';
import { snapToCell } from '@nearby/geo';
import sharp from 'sharp';
import { io, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { OtpSender } from '../src/modules/auth/otp-sender.js';
import { startWorker } from '../src/start-worker.js';
import { testEnv } from './env.js';
import { codeOf, startTestApi, type TestApi } from './helpers.js';

/**
 * Two phones and a moderator, from the first code to a deleted account. Everything goes through the
 * public API: no step is written straight to the database, except hiring the moderator.
 */
let api: TestApi;
let worker: Awaited<ReturnType<typeof startWorker>>;
const codes = new Map<string, string>();
const sockets: Socket[] = [];

beforeAll(async () => {
  [api, worker] = await Promise.all([startTestApi(), startWorker(testEnv)]);
  await api.reset();
  vi.spyOn(api.app.get(OtpSender), 'send').mockImplementation((phone, code) => {
    codes.set(phone, code);
    return Promise.resolve();
  });
});
afterAll(async () => {
  for (const socket of sockets) socket.disconnect();
  await Promise.all([api.close(), worker.close()]);
});

type Phone = Awaited<ReturnType<typeof newPhone>>;

async function newPhone(number: string) {
  const { challengeId } = signInCodeSchema.parse(
    (await api.call('post', '/auth/otp/request', null, { phone: number })).body,
  );
  const verified = await api.call('post', '/auth/otp/verify', null, {
    phone: number,
    code: codes.get(number),
    challengeId,
  });
  expect(verified.status, JSON.stringify(verified.body)).toBe(200);
  const tokens = tokensSchema.parse(verified.body);
  const as = { token: tokens.accessToken };
  const ask = async (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object) => {
    const res = await api.call(method, path, as, body);
    expect(res.status, `${method} ${path}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body as unknown;
  };
  return { number, as, ask, state: async () => meSchema.parse(await ask('get', '/me')) };
}

async function agree(phone: Phone, purpose: string) {
  const { version } = consentNoticeSchema.parse(
    await phone.ask('get', `/consent-notice?purpose=${purpose}`),
  );
  await phone.ask('post', '/me/consents', { purpose, noticeVersion: version });
}

async function sendPhoto(phone: Phone, colour: string) {
  const file = await sharp({
    create: { width: 900, height: 1200, channels: 3, background: colour },
  })
    .jpeg()
    .toBuffer();
  const { photoId, url, headers } = photoUploadSchema.parse(
    await phone.ask('post', '/me/photos/uploads', {
      contentType: 'image/jpeg',
      bytes: file.length,
    }),
  );
  const put = await fetch(url, { method: 'PUT', headers, body: new Uint8Array(file) });
  expect(put.status).toBe(200);
  await phone.ask('post', `/me/photos/${photoId}/complete`);
}

async function signUp(number: string, displayName: string, gender: string) {
  const phone = await newPhone(number);
  await agree(phone, 'core_service');
  await phone.ask('post', '/me/birth-date', { birthDate: '1998-04-02' });
  await phone.ask('put', '/me/profile', {
    displayName,
    gender,
    bio: 'Chai before anything',
    occupation: null,
    showOccupation: false,
  });
  await sendPhoto(phone, '#c33');
  await sendPhoto(phone, '#36c');
  const { items } = interestsSchema.parse(await phone.ask('get', '/interests'));
  await phone.ask('put', '/me/interests', { ids: items.slice(0, 3).map(({ id }) => id) });
  await phone.ask('put', '/me/preferences', {
    intents: ['friendship'],
    interestedIn: ['woman', 'man'],
    ageMin: 18,
    ageMax: 40,
  });
  expect(await phone.state()).toMatchObject({ status: 'onboarding', onboarding: [] });
  await vi.waitFor(
    async () => {
      const photos = myPhotosSchema.parse(await phone.ask('get', '/me/photos')).items;
      expect(photos.map(({ state }) => state)).toEqual(['in_review', 'in_review']);
    },
    { timeout: 15_000, interval: 100 },
  );
  return phone;
}

const goNearby = async (phone: Phone, lat: number) => {
  await agree(phone, 'location_discovery');
  await phone.ask('put', '/nearby/session', {
    cell: snapToCell({ lat, lng: 73.8948 }),
    radiusM: 1000,
    intents: ['friendship'],
    durationMinutes: 60,
  });
};
const deck = async (phone: Phone): Promise<Card[]> =>
  deckSchema.parse(await phone.ask('post', '/nearby/deck', { exclude: [] })).items;

function listen({ as }: Phone) {
  const address = api.server.address();
  const port = typeof address === 'object' ? address?.port : undefined;
  const socket = io(`http://127.0.0.1:${port}`, {
    path: REALTIME_PATH,
    transports: ['websocket'],
    auth: { token: as.token },
  });
  sockets.push(socket);
  const heard: { event: string; data: unknown }[] = [];
  socket.onAny((event: string, data: unknown) => heard.push({ event, data }));
  return { heard, opened: new Promise<void>((resolve) => socket.on('connect', resolve)) };
}

it('goes from the first code to a match, a chat, a report and a deleted account', async () => {
  const [asha, ravi] = await Promise.all([
    signUp('+919800000001', 'Asha', 'woman'),
    signUp('+919800000002', 'Ravi', 'man'),
  ]);

  // Nobody appears before a person has looked at the photos.
  expect(codeOf(await api.call('get', '/nearby/session', asha.as))).toBe('FORBIDDEN');
  const moderator = await api.staff();
  const { items: photos } = photoQueueSchema.parse(
    (await api.call('get', '/admin/photos', moderator)).body,
  );
  expect(photos).toHaveLength(4);
  for (const { id } of photos) {
    await api
      .call('post', `/admin/photos/${id}/decision`, moderator, { decision: 'approve' })
      .expect(204);
  }
  expect((await asha.state()).status).toBe('active');

  // They are some 400 m apart, and learn only that it is a walk.
  await goNearby(asha, 18.5362);
  await goNearby(ravi, 18.5398);
  const [card] = await deck(asha);
  expect(card).toMatchObject({ displayName: 'Ravi', distance: 'walking_distance' });
  expect((await fetch(card?.photos[0]?.url ?? '')).status).toBe(200);

  const phone = listen(asha);
  await phone.opened;
  expect(await asha.ask('post', '/swipes', { targetId: card?.id, direction: 'like' })).toEqual({
    match: null,
  });
  const [back] = await deck(ravi);
  const liked = (await ravi.ask('post', '/swipes', {
    targetId: back?.id,
    direction: 'like',
  })) as { match: unknown };
  const match = matchSchema.parse(liked.match);
  const chat = `/conversations/${match.conversationId}/messages`;

  const clientMessageId = randomUUID();
  const sent = messageSchema.parse(
    await ravi.ask('post', chat, { clientMessageId, body: 'Chai at six?' }),
  );
  await vi.waitFor(() => {
    expect(phone.heard.map(({ event }) => event)).toEqual(
      expect.arrayContaining(['match:new', 'message:new']),
    );
  });
  expect(messagesSchema.parse(await asha.ask('get', chat)).items).toEqual([sent]);
  await asha.ask('post', `/conversations/${match.conversationId}/read`, { seq: sent.seq });
  expect(messagesSchema.parse(await ravi.ask('get', chat)).otherReadSeq).toBe(sent.seq);

  // An urgent report hides Ravi and ends the chat before anybody has read it.
  await asha.ask('post', '/reports', {
    userId: card?.id,
    reason: 'threat_or_violence',
    details: 'He knows where I work',
    block: true,
  });
  expect(matchesSchema.parse(await asha.ask('get', '/matches')).items).toEqual([]);
  const refused = await api.call('post', chat, ravi.as, {
    clientMessageId: randomUUID(),
    body: 'Why?',
  });
  expect(refused.status).toBeGreaterThanOrEqual(400);
  const queue = reportQueueSchema.parse((await api.call('get', '/admin/reports', moderator)).body);
  expect(queue.items[0]).toMatchObject({ reportedName: 'Ravi', urgent: true, onHold: true });
  await api
    .call('post', `/admin/reports/${queue.items[0]?.id}/decision`, moderator, {
      action: 'suspend',
      note: 'Threatened her',
    })
    .expect(204);
  expect((await ravi.state()).status).toBe('suspended');

  // Both can still take their information along, and leave.
  for (const [person, words] of [
    [ravi, ['Chai at six?']],
    [asha, []],
  ] as const) {
    codes.delete(person.number);
    await person.ask('post', '/me/export/code');
    const copy = exportSchema.parse(
      await person.ask('post', '/me/export', { code: codes.get(person.number) }),
    );
    expect(copy.messagesSent.map(({ text }) => text)).toEqual(words);
  }
  codes.delete(asha.number);
  await asha.ask('post', '/me/deletion/code');
  await asha.ask('post', '/me/deletion', { code: codes.get(asha.number) });
  expect((await api.call('get', '/me', asha.as)).status).toBe(401);
}, 60_000);
