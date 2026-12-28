import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  adminAccountSchema,
  exportSchema,
  flaggedSchema,
  matchesSchema,
  notificationsSchema,
  photoQueueSchema,
  type ReportReason,
  reportDetailSchema,
  reportQueueSchema,
  verificationSchema,
} from '@nearby/contracts';
import { snapToCell } from '@nearby/geo';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RESPONSE_POLICY } from '../src/config/policies.js';
import { OtpSender } from '../src/modules/auth/otp-sender.js';
import { MessageChecks } from '../src/modules/chat/message-checks.js';
import { ServedDeck } from '../src/modules/discovery/served-deck.js';
import { ScanDetector } from '../src/modules/location/scan-detector.js';
import { DB, type Database } from '../src/database/database.module.js';
import { RealtimePublisher } from '../src/modules/realtime/realtime.publisher.js';
import { codeOf, type Member, startTestApi, type TestApi } from './helpers.js';

let api: TestApi;
let asha: Member;
let ravi: Member;
let moderator: { token: string };
let admin: { token: string };
beforeAll(async () => {
  api = await startTestApi({ SELFIE_VERIFIER: 'development' });
});
afterAll(() => api.close());
beforeEach(async () => {
  await api.reset();
  asha = await api.member({ name: 'Asha' });
  ravi = await api.member({ name: 'Ravi', gender: 'man' });
  [moderator, admin] = [await api.staff('moderator'), await api.staff('admin')];
});

const report = async (by: Member, about: Member, reason: ReportReason = 'harassment') => {
  await api.app.get(ServedDeck).add(by.id, [{ id: about.id, sharedIntents: ['friendship'] }]);
  await api
    .call('post', '/reports', by, { userId: about.id, reason, details: 'Details', block: false })
    .expect(204);
  const { rows } = await api.db.query<{ id: string }>(
    'SELECT id FROM reports ORDER BY created_at DESC LIMIT 1',
  );
  return (rows[0] as { id: string }).id;
};
const queue = async () =>
  reportQueueSchema.parse((await api.call('get', '/admin/reports', moderator)).body);
const decide = (id: string, action: string, as = moderator) =>
  api.call('post', `/admin/reports/${id}/decision`, as, { action, note: 'Checked it' });
const act = (who: Member, action: string, as = admin) =>
  api.call('post', `/admin/accounts/${who.id}/actions`, as, { action, note: 'Checked it' });
const statusOf = async (who: Member) =>
  (await api.db.query<{ status: string }>('SELECT status FROM users WHERE id = $1', [who.id]))
    .rows[0]?.status;
const notified = async (who: Member) =>
  notificationsSchema
    .parse((await api.call('get', '/notifications', who)).body)
    .items.map((item) => item.type);
const signals = async (who: Member) =>
  (
    await api.db.query<{ kind: string }>('SELECT kind FROM risk_signals WHERE user_id = $1', [
      who.id,
    ])
  ).rows.map((row) => row.kind);

describe('staff sign-in', () => {
  it('keeps app users out, and staff out of the app', async () => {
    await api.call('get', '/admin/reports', null).expect(401);
    await api.call('get', '/admin/reports', asha).expect(401);
    await api.call('get', '/me', admin).expect(401);
    expect((await api.call('get', '/admin/me', moderator)).body).toEqual({
      email: 'moderator@example.com',
      role: 'moderator',
    });
  });

  it('ends at once when somebody leaves the team', async () => {
    await api.db.query(`UPDATE staff_users SET is_active = false WHERE role = 'moderator'`);
    await api.call('get', '/admin/me', moderator).expect(401);
  });

  it('cannot be granted by the API itself', async () => {
    const db = api.app.get<Database>(DB);
    await expect(
      db.execute(`INSERT INTO staff_users (email, role) VALUES ('x@example.com', 'admin')`),
    ).rejects.toThrow();
    await expect(db.execute(`UPDATE staff_users SET role = 'admin'`)).rejects.toThrow();
  });

  describe('through an identity provider', () => {
    const issuer = 'https://login.example.com';
    let provider: Server;
    let sso: TestApi;
    let sign: (claims?: object, audience?: string) => Promise<{ token: string }>;
    beforeAll(async () => {
      const { publicKey, privateKey } = await generateKeyPair('RS256');
      const keys = JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), kid: 'k' }] });
      provider = createServer((_req, res) => {
        res.setHeader('Content-Type', 'application/json').end(keys);
      });
      await new Promise<void>((done) => {
        provider.listen(0, '127.0.0.1', done);
      });
      sso = await startTestApi({
        STAFF_OIDC_ISSUER: issuer,
        STAFF_OIDC_AUDIENCE: 'nearby-staff',
        STAFF_OIDC_JWKS_URL: `http://127.0.0.1:${(provider.address() as AddressInfo).port}/keys`,
      });
      sign = async (claims = {}, audience = 'nearby-staff') => ({
        token: await new SignJWT({
          sub: 'person-1',
          email: 'Moderator@example.com',
          email_verified: true,
          ...claims,
        })
          .setProtectedHeader({ alg: 'RS256', kid: 'k' })
          .setIssuer(issuer)
          .setAudience(audience)
          .setExpirationTime('5m')
          .sign(privateKey),
      });
    });
    afterAll(async () => {
      await sso.close();
      provider.close();
    });

    it('accepts a colleague and remembers who they are', async () => {
      await sso.call('get', '/admin/me', await sign()).expect(200);
      // The address was given to somebody else later.
      await sso.call('get', '/admin/me', await sign({ sub: 'person-2' })).expect(401);
      await sso.call('get', '/admin/me', await sign()).expect(200);
    });

    it('refuses strangers, unverified addresses, other apps and development tokens', async () => {
      for (const token of [
        await sign({ email: 'stranger@example.com' }),
        await sign({ email_verified: false }),
        await sign({}, 'another-app'),
        moderator,
        asha,
      ]) {
        await sso.call('get', '/admin/me', token).expect(401);
      }
    });
  });
});

describe('an urgent report', () => {
  afterAll(() => {
    RESPONSE_POLICY.hours = {};
  });

  it('rehearsal: hidden at once, seen, decided and closed within its deadline', async () => {
    // The real number waits for the lawyer. This only proves that a deadline works.
    RESPONSE_POLICY.hours = { intimate_imagery: 2 };
    const meera = await api.member({ name: 'Meera' });
    const match = await api.match(meera, ravi);
    const publish = vi.spyOn(api.app.get(RealtimePublisher), 'publish');
    const id = await report(asha, ravi, 'intimate_imagery');

    // Nobody sees them, before anyone has looked at the report.
    expect(await statusOf(ravi)).toBe('onboarding');
    expect(matchesSchema.parse((await api.call('get', '/matches', meera)).body).items).toEqual([]);

    const { items, waiting } = await queue();
    expect(waiting).toBe(1);
    expect(items[0]).toMatchObject({ id, urgent: true, onHold: true, reportedName: 'Ravi' });
    const due = Date.parse(items[0]?.dueAt ?? '') - Date.parse(items[0]?.createdAt ?? '');
    expect(Math.round(due / 60_000)).toBe(120);

    const opened = await api.call('get', `/admin/reports/${id}`, moderator);
    expect(reportDetailSchema.parse(opened.body)).toMatchObject({
      status: 'in_review',
      details: 'Details',
      evidence: { displayName: 'Ravi' },
      account: { id: ravi.id, onHold: true },
    });

    await decide(id, 'ban', admin).expect(204);
    expect(await statusOf(ravi)).toBe('banned');
    await api.call('get', '/me', ravi).expect(401);
    const { rows: ended } = await api.db.query('SELECT end_reason FROM matches WHERE id = $1', [
      match.id,
    ]);
    expect(ended).toEqual([{ end_reason: 'moderation' }]);
    expect(publish).toHaveBeenCalledWith([meera.id], 'match:ended', { matchId: match.id });
    expect(await notified(asha)).toEqual(['report_handled']);
    expect((await queue()).waiting).toBe(0);

    const { rows: trail } = await api.db.query(
      'SELECT action, staff_id IS NOT NULL AS signed FROM moderation_actions ORDER BY id',
    );
    expect(trail).toEqual([
      { action: 'view_evidence', signed: true },
      { action: 'ban', signed: true },
    ]);
  });

  it('is announced every minute once it is late', async () => {
    await report(asha, ravi, 'underage');
    await api.db.query(`UPDATE reports SET due_at = now() - interval '1 minute'`);
    const housekeeping = api.housekeeping();
    const error = vi
      .spyOn((housekeeping as unknown as { logger: { error: () => void } }).logger, 'error')
      .mockImplementation(() => undefined);
    await housekeeping.run();
    expect(error).toHaveBeenCalledWith({ reports: 1 }, expect.any(String));
  });

  it('brings the person back when dismissed, and the same reporter cannot hide them again', async () => {
    await decide(await report(asha, ravi, 'underage'), 'dismiss').expect(204);
    expect(await statusOf(ravi)).toBe('active');
    await report(asha, ravi, 'underage');
    expect(await statusOf(ravi)).toBe('active');
  });

  it('cannot be used by people who are hidden themselves, or whose last one was dismissed', async () => {
    const meera = await api.member({ name: 'Meera' });
    await report(asha, ravi, 'underage');
    await report(ravi, asha, 'underage');
    expect(await statusOf(asha)).toBe('active');
    await decide(await report(meera, await api.member(), 'underage'), 'dismiss').expect(204);
    await report(meera, await api.member(), 'underage');
    const { rows } = await api.db.query('SELECT id FROM users WHERE review_hold_at IS NOT NULL');
    expect(rows).toEqual([{ id: ravi.id }]);
  });

  it('counts once while it waits, and very many go to the end of the queue', async () => {
    const id = await report(asha, ravi, 'underage');
    expect(await report(asha, ravi, 'underage')).toBe(id);
    expect((await queue()).waiting).toBe(1);
    await api.db.query(`UPDATE reports SET evidence = evidence || '{"frequentReporter": true}'`);
    const calm = await report(await api.member(), ravi);
    expect((await queue()).items.map((item) => item.id)).toEqual([calm, id]);
    const second = await api.call('get', '/admin/reports?skip=1', moderator);
    expect(reportQueueSchema.parse(second.body).items.map((item) => item.id)).toEqual([id]);
  });

  it('keeps the person hidden while another urgent report waits', async () => {
    const first = await report(asha, ravi, 'underage');
    await report(await api.member(), ravi, 'threat_or_violence');
    await decide(first, 'dismiss').expect(204);
    expect(await statusOf(ravi)).toBe('onboarding');
    await act(ravi, 'release', moderator).expect(204);
    expect(await statusOf(ravi)).toBe('active');
  });
});

describe('decisions', () => {
  it('an ordinary report hides nobody', async () => {
    await report(asha, ravi);
    expect(await statusOf(ravi)).toBe('active');
  });

  it('are made once, even by two people at the same moment', async () => {
    const id = await report(asha, ravi);
    const answers = await Promise.all([decide(id, 'warn'), decide(id, 'suspend', admin)]);
    expect(answers.map((res) => res.status).sort()).toEqual([204, 409]);
  });

  it('a warning reaches the person, a suspension can be undone by an admin', async () => {
    await decide(await report(asha, ravi), 'warn').expect(204);
    expect(await notified(ravi)).toEqual(['warning']);
    await act(ravi, 'suspend', moderator).expect(204);
    expect(await statusOf(ravi)).toBe('suspended');
    expect((await act(ravi, 'unsuspend', moderator)).status).toBe(403);
    await act(ravi, 'unsuspend').expect(204);
    expect(await statusOf(ravi)).toBe('active');
  });

  it('closing an account takes an admin, and nothing is saved when refused', async () => {
    const id = await report(asha, ravi);
    expect(codeOf(await decide(id, 'ban'))).toBe('FORBIDDEN');
    expect(await statusOf(ravi)).toBe('active');
    expect((await queue()).waiting).toBe(1);
  });

  it('show in the history, and looking at an account is recorded', async () => {
    await act(ravi, 'warn', moderator).expect(204);
    const res = await api.call('get', `/admin/accounts/${ravi.id}`, moderator);
    expect(adminAccountSchema.parse(res.body)).toMatchObject({
      displayName: 'Ravi',
      history: [{ action: 'warn', note: 'Checked it', by: 'moderator@example.com' }],
    });
    const { rowCount } = await api.db.query(
      `SELECT 1 FROM moderation_actions WHERE action = 'view_account'`,
    );
    expect(rowCount).toBe(1);
    await api
      .call('get', '/admin/accounts/0197a1b2-7c3d-7e4f-8a5b-6c7d8e9f0a1b', moderator)
      .expect(404);
  });
});

describe('photo checks', () => {
  it('can take down a photo that was approved', async () => {
    const res = await api.call('get', `/admin/accounts/${ravi.id}`, moderator);
    const [photo] = adminAccountSchema.parse(res.body).photos;
    expect(photo?.approved).toBe(true);
    const path = `/admin/photos/${photo?.id}/decision`;
    await api.call('post', path, moderator, { decision: 'reject' }).expect(204);
    // One photo is too few, so the account is no longer complete.
    expect(await statusOf(ravi)).toBe('onboarding');
  });

  it('show copies on other accounts, and one decision per photo', async () => {
    await api.db.query('UPDATE user_photos SET fingerprint = 12345 WHERE user_id = $1', [asha.id]);
    // Two bits different.
    await api.db.query(
      `UPDATE user_photos SET fingerprint = 12345 # 3, status = 'pending'
       WHERE user_id = $1 AND position = 0`,
      [ravi.id],
    );
    const { items } = photoQueueSchema.parse(
      (await api.call('get', '/admin/photos', moderator)).body,
    );
    expect(items).toMatchObject([{ userId: ravi.id, displayName: 'Ravi', alsoUsedBy: [asha.id] }]);
    const path = `/admin/photos/${items[0]?.id}/decision`;
    await api.call('post', path, moderator, { decision: 'reject' }).expect(204);
    await api.call('post', path, moderator, { decision: 'approve' }).expect(409);
    expect(await notified(ravi)).toEqual(['photo_rejected']);
  });
});

describe('automatic checks', () => {
  const cells = Array.from({ length: 12 }, (_, i) =>
    snapToCell({ lat: 18.5 + i / 100, lng: 73.9 }),
  );

  it('notice someone who sees one person from many places, and slow their decks', async () => {
    const scans = api.app.get(ScanDetector);
    for (const cell of cells.slice(0, 4)) await scans.showed(asha.id, cell, [ravi.id]);
    expect(await signals(asha)).toEqual([]);
    await scans.showed(asha.id, cells[4] as (typeof cells)[0], [ravi.id]);
    await scans.showed(asha.id, cells[4] as (typeof cells)[0], [ravi.id]);
    expect(await signals(asha)).toEqual(['following']);

    await api
      .call('put', '/nearby/session', asha, {
        cell: cells[0],
        radiusM: 500,
        intents: ['friendship'],
        durationMinutes: 60,
      })
      .expect(200);
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      statuses.push((await api.call('post', '/nearby/deck', asha, {})).status);
    }
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('notice walking along a border, and moving a lot without answering cards', async () => {
    const scans = api.app.get(ScanDetector);
    for (let i = 0; i < 24; i++) await scans.moved(asha.id, 2, false);
    expect(await signals(asha)).toEqual(['edge_crossing']);
    await scans.moved(ravi.id, 15, true);
    expect(await signals(ravi)).toEqual(['scanning']);
  });

  it('notice links to several new matches and one text to many, without keeping any', async () => {
    const checks = api.app.get(MessageChecks);
    const message = (i: number, body: string) => ({
      conversationId: `0197a1b2-7c3d-7e4f-8a5b-6c7d8e9f0a1${i}`,
      seq: 1,
      senderId: ravi.id,
      clientMessageId: null,
      body,
      createdAt: new Date().toISOString(),
    });
    for (let i = 0; i < 3; i++) await checks.look(ravi.id, message(i, 'see bit.ly/abc'));
    expect(await signals(ravi)).toEqual(['risky_messages']);
    const text = 'Hello dear, I work abroad and want to know you better';
    for (let i = 0; i < 5; i++) await checks.look(asha.id, message(i, text));
    // The same conversation again does not count.
    await checks.look(asha.id, message(1, text));
    expect(await signals(asha)).toEqual(['repeated_message']);
    const kept = await Promise.all(
      (await api.redis.keys('same:*')).map((key) => api.redis.smembers(key)),
    );
    expect(JSON.stringify(kept)).not.toContain('abroad');

    const flagged = async () =>
      flaggedSchema
        .parse((await api.call('get', '/admin/accounts/flagged', moderator)).body)
        .items.map((item) => item.userId);
    expect((await flagged()).sort()).toEqual([asha.id, ravi.id].sort());
    await act(asha, 'release', moderator).expect(204);
    expect(await flagged()).toEqual([ravi.id]);
  });
});

describe('the verified badge', () => {
  const state = async () =>
    verificationSchema.parse((await api.call('get', '/me/verification', asha)).body).state;
  const agree = async () => {
    const notice = await api.call('get', '/consent-notice?purpose=selfie_verification', null);
    await api
      .call('post', '/me/consents', asha, {
        purpose: 'selfie_verification',
        noticeVersion: (notice.body as { version: string }).version,
      })
      .expect(204);
  };
  const photoIds = async () =>
    (
      await api.db.query<{ id: string }>(
        'SELECT id FROM user_photos WHERE user_id = $1 ORDER BY position',
        [asha.id],
      )
    ).rows.map((row) => row.id);

  it('needs its own agreement', async () => {
    expect(await state()).toBe('none');
    expect(codeOf(await api.call('post', '/me/verification', asha))).toBe('CONSENT_REQUIRED');
  });

  it('goes to the photos that were compared, and leaves when another comes first', async () => {
    await agree();
    await api.db.query(
      `INSERT INTO user_photos (user_id, storage_key, position, status, uploaded_at, processed_at)
       VALUES ($1, 'later', 2, 'pending', now(), now())`,
      [asha.id],
    );
    await api.call('post', '/me/verification', asha).expect(201);
    await api.db.query(`UPDATE user_photos SET status = 'approved' WHERE storage_key = 'later'`);
    expect(await state()).toBe('verified');
    expect(await notified(asha)).toEqual(['verified']);

    const [first, second, later] = (await photoIds()) as [string, string, string];
    await api.call('put', '/me/photos/order', asha, { ids: [second, first, later] }).expect(204);
    expect(await state()).toBe('verified');
    await api.call('put', '/me/photos/order', asha, { ids: [later, first, second] }).expect(204);
    expect(await state()).toBe('none');
  });

  it('goes away with the agreement', async () => {
    await agree();
    await api.call('post', '/me/verification', asha).expect(201);
    expect(await state()).toBe('verified');
    await api.call('delete', '/me/consents/selfie_verification', asha).expect(204);
    expect(await state()).toBe('none');
    expect((await api.db.query('SELECT 1 FROM verifications')).rowCount).toBe(0);
    expect(await statusOf(asha)).toBe('active');
  });
});

describe('a copy of my data', () => {
  it('needs a fresh code, and holds my words but nobody else’s', async () => {
    const { conversationId } = await api.match(asha, ravi);
    await api.db.query(
      `INSERT INTO messages (conversation_id, seq, sender_id, client_message_id, body)
       VALUES ($1, 1, $2, gen_random_uuid(), 'mine'), ($1, 2, $3, gen_random_uuid(), 'theirs')`,
      [conversationId, asha.id, ravi.id],
    );
    await report(ravi, asha);
    const send = vi.spyOn(api.app.get(OtpSender), 'send');
    await api.call('post', '/me/export', asha, { code: '000000' }).expect(400);
    await api.call('post', '/me/export/code', asha).expect(202);
    const code = send.mock.calls[0]?.[1];
    const res = await api.call('post', '/me/export', asha, { code });
    expect(res.status).toBe(200);
    const data = exportSchema.parse(res.body);
    expect(data.account).toMatchObject({ phone: asha.phone, birthDate: '1998-01-01' });
    expect(data.messagesSent).toMatchObject([{ to: 'Ravi', text: 'mine' }]);
    expect(data.photos).toHaveLength(2);
    expect(data.interests).toHaveLength(3);
    expect(data).toMatchObject({ pushDevices: [], deletionRequests: [] });
    // Nobody learns from this that they were reported, or what the other wrote.
    expect(res.text).not.toContain('theirs');
    expect(res.text).not.toContain('Details');
    expect(res.text).not.toContain(ravi.phone);
    await api.call('post', '/me/export', asha, { code }).expect(400);
  });
});
