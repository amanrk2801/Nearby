import { consentNoticeSchema, interestsSchema, meSchema } from '@nearby/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB, type Database } from '../src/database/database.module.js';
import { DevelopmentOtpSender, OtpSender } from '../src/modules/auth/otp-sender.js';
import { AccountEraser } from '../src/modules/deletion/account-eraser.js';
import { testEnv } from './env.js';
import { codeOf, type Member, startTestApi, type TestApi } from './helpers.js';

let api: TestApi;
let me: Member;
let code = '';
beforeAll(async () => {
  api = await startTestApi();
  const sender = api.app.get<DevelopmentOtpSender>(OtpSender);
  vi.spyOn(sender, 'send').mockImplementation((_phone, sent) => {
    code = sent;
    return Promise.resolve();
  });
});
afterAll(() => api.close());
beforeEach(async () => {
  await api.reset();
  me = await api.member();
});

const account = async (as = me) => meSchema.parse((await api.call('get', '/me', as)).body);
const statusOf = async (id = me.id) =>
  (await api.db.query<{ status: string }>('SELECT status FROM users WHERE id = $1', [id])).rows[0]
    ?.status;

describe('interests', () => {
  const choose = (ids: number[]) => api.call('put', '/me/interests', me, { ids });
  const catalogue = async () =>
    interestsSchema.parse((await api.call('get', '/interests', me)).body).items;

  it('replaces the set', async () => {
    const ids = (await catalogue()).slice(-4).map((interest) => interest.id);
    await choose(ids).expect(200);
    const mine = interestsSchema.parse((await api.call('get', '/me/interests', me)).body).items;
    expect(mine.map((interest) => interest.id).sort()).toEqual([...ids].sort());
  });

  it('refuses unknown ones, and retired ones unless already chosen', async () => {
    expect(codeOf(await choose([1, 2, 30_000]))).toBe('CONFLICT');
    await api.db.query('UPDATE interests SET is_active = false WHERE id IN (1, 40)');
    try {
      expect((await catalogue()).some((interest) => interest.id === 1)).toBe(false);
      await choose([1, 2, 3]).expect(200);
      expect(codeOf(await choose([40, 2, 3]))).toBe('CONFLICT');
    } finally {
      await api.db.query('UPDATE interests SET is_active = true');
    }
  });
});

describe('preferences', () => {
  const PREFERENCES = { intents: ['dating'], interestedIn: ['man'], ageMin: 24, ageMax: 32 };

  it('are saved and returned', async () => {
    const res = await api.call('put', '/me/preferences', me, PREFERENCES);
    expect(res.body).toEqual(PREFERENCES);
    expect((await api.call('get', '/me/preferences', me)).body).toEqual(PREFERENCES);
  });

  it('cannot reach below 18', async () => {
    const res = await api.call('put', '/me/preferences', me, { ...PREFERENCES, ageMin: 17 });
    expect(codeOf(res)).toBe('VALIDATION_FAILED');
  });
});

describe('being visible', () => {
  const nearby = () =>
    api.db.query(
      `INSERT INTO active_sessions (user_id, cell_center, radius_m, intents, expires_at)
       VALUES ($1, 'POINT(73.85 18.52)', 500, '{friendship}', now() + interval '1 hour')`,
      [me.id],
    );
  const hidden = async () => {
    expect(await statusOf()).toBe('onboarding');
    expect((await api.db.query('SELECT 1 FROM active_sessions')).rowCount).toBe(0);
  };

  it('ends with consent, together with the Nearby session, and returns with it', async () => {
    await nearby();
    await api.call('delete', '/me/consents/core_service', me).expect(204);
    await hidden();
    const notice = (await api.call('get', '/consent-notice', null)).body as { version: string };
    await api
      .call('post', '/me/consents', me, {
        purpose: 'core_service',
        noticeVersion: notice.version,
      })
      .expect(204);
    expect(await statusOf()).toBe('active');
  });

  it('ends when too few photos are left', async () => {
    await nearby();
    const { rows } = await api.db.query<{ id: string }>('SELECT id FROM user_photos LIMIT 1');
    await api.call('delete', `/me/photos/${rows[0]?.id}`, me).expect(204);
    await hidden();
    expect((await account()).onboarding).toEqual(['photos']);
  });

  it('needs a photo that our team has approved', async () => {
    await api.db.query(`UPDATE user_photos SET status = 'pending'`);
    await api.call('put', '/me/interests', me, { ids: [4, 5, 6] }).expect(200);
    expect(await account()).toMatchObject({ status: 'onboarding', onboarding: [] });
    // Privacy can be chosen before anybody sees the profile.
    await api.call('patch', '/me/settings', me, { showOnlineStatus: false }).expect(200);
  });

  it('is not given back to a suspended account', async () => {
    await api.db.query(`UPDATE users SET status = 'suspended'`);
    await api.call('delete', '/me/consents/core_service', me).expect(204);
    expect(await statusOf()).toBe('suspended');
    await api.call('put', '/me/interests', me, { ids: [4, 5, 6] }).expect(403);
  });
});

describe('deleting an account', () => {
  const askCode = async () => {
    await api.call('post', '/me/deletion/code', me).expect(202);
    return code;
  };
  const erase = async () => {
    await api.db.query('UPDATE deletion_requests SET execute_after = now()');
    await new AccountEraser(api.app.get<Database>(DB), testEnv).run();
  };

  it('needs a code sent for this purpose', async () => {
    await api.call('post', '/auth/otp/request', null, { phone: me.phone }).expect(202);
    expect(codeOf(await api.call('post', '/me/deletion', me, { code }))).toBe('OTP_EXPIRED');
    expect(await statusOf()).toBe('active');
  });

  it('hides the account and signs out at once, and can be cancelled', async () => {
    await api.call('post', '/me/deletion', me, { code: await askCode() }).expect(202);
    expect(await statusOf()).toBe('onboarding');
    await api.call('get', '/me', me).expect(401);

    me = await api.signIn(me.phone);
    const { deletionAt } = await account();
    expect(Date.parse(deletionAt as string)).toBeGreaterThan(Date.now() + 6 * 86_400_000);
    await api.call('delete', '/me/deletion', me).expect(204);
    expect(await account()).toMatchObject({ status: 'active', deletionAt: null });
    expect(codeOf(await api.call('delete', '/me/deletion', me))).toBe('CONFLICT');
    await erase();
    expect(await statusOf()).toBe('active');
  });

  it('leaves no personal data in any table', async () => {
    const other = await api.member({ name: 'Ravi' });
    const [low, high] = [me.id, other.id].sort();
    await api.db.query(
      `WITH m AS (INSERT INTO matches (user_a, user_b, shared_intents)
                  VALUES ($1, $2, '{friendship}') RETURNING id),
            c AS (INSERT INTO conversations (match_id) SELECT id FROM m RETURNING id)
       INSERT INTO messages (conversation_id, seq, sender_id, client_message_id, body)
       SELECT id, 1, $3, gen_random_uuid(), 'hello' FROM c`,
      [low, high, me.id],
    );
    await api.db.query(`INSERT INTO swipes VALUES ($1, $2, 'like'), ($2, $1, 'like')`, [low, high]);
    await api.call('post', '/me/deletion', me, { code: await askCode() }).expect(202);
    await erase();

    // Every column that refers to an account, found from the database itself.
    const { rows } = await api.db.query<{ t: string; c: string }>(
      `SELECT conrelid::regclass::text AS t, a.attname AS c FROM pg_constraint k
       JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
       WHERE k.contype = 'f' AND k.confrelid = 'users'::regclass`,
    );
    expect(rows.length).toBeGreaterThan(15);
    const left = [];
    for (const { t, c } of rows) {
      const found = await api.db.query(`SELECT 1 FROM ${t} WHERE ${c} = $1`, [me.id]);
      if (found.rowCount) left.push(t);
    }
    // What was agreed to and when, and that deletion was asked for. Neither says who it was.
    expect(left.sort()).toEqual(['consents', 'deletion_requests']);
    const { rows: users } = await api.db.query('SELECT * FROM users WHERE id = $1', [me.id]);
    expect(users[0]).toMatchObject({
      status: 'deleted',
      phone_e164: null,
      phone_hmac: null,
      birth_date: null,
    });
    expect(await statusOf(other.id)).toBe('active');
    // The same number starts afresh.
    expect((await api.signIn(me.phone)).id).not.toBe(me.id);
  });

  const leave = async () => {
    await api.redis.del(...(await api.redis.keys('limit:otp:*')), 'none');
    await api.call('post', '/me/deletion', me, { code: await askCode() }).expect(202);
    await erase();
  };
  const report = (reason: string) =>
    api.db.query(`INSERT INTO reports (reporter_id, reported_id, reason) VALUES ($1, $2, $3)`, [
      other.id,
      me.id,
      reason,
    ]);
  const decide = async (action: string) => {
    const { rows } = await api.db.query<{ id: string }>(
      `SELECT id FROM reports WHERE status = 'open'`,
    );
    await api
      .call('post', `/admin/reports/${rows[0]?.id}/decision`, await api.staff('admin'), {
        action,
        note: 'Checked it',
      })
      .expect(204);
  };
  const onHold = async (id: string) =>
    (await api.db.query('SELECT 1 FROM users WHERE id = $1 AND review_hold_at IS NOT NULL', [id]))
      .rowCount === 1;
  const hash = async () =>
    (
      await api.db.query<{ h: Buffer | null }>('SELECT phone_hmac AS h FROM users WHERE id = $1', [
        me.id,
      ])
    ).rows[0]?.h;
  let other: Member;

  it.each([
    ['ban', 'suspended'],
    ['dismiss', 'onboarding'],
  ])('is not a way out of a report: %s reaches the new account', async (action, status) => {
    other = await api.member();
    await report('underage');
    await leave();
    const again = await api.signIn(me.phone);
    expect(await onHold(again.id)).toBe(true);
    await decide(action);
    // A ban ends the new account, too.
    expect(await statusOf(again.id)).toBe(action === 'ban' ? 'banned' : status);
    expect(await onHold(again.id)).toBe(false);
    if (action === 'dismiss') expect(await hash()).toBeNull();
  });

  it('is not a way out of a decision that comes before returning', async () => {
    other = await api.member();
    await report('threat_or_violence');
    await leave();
    await decide('suspend');
    expect(await statusOf((await api.signIn(me.phone)).id)).toBe('suspended');
  });

  it('is not a way around the age limit, which ends on time', async () => {
    await api.db.query(
      `UPDATE users SET status = 'onboarding', birth_date = NULL, age_refused_at = now() WHERE id = $1`,
      [me.id],
    );
    await leave();
    const again = await api.signIn(me.phone);
    const notice = await api.call('get', '/consent-notice?purpose=core_service', null);
    const { version } = consentNoticeSchema.parse(notice.body);
    await api
      .call('post', '/me/consents', again, { purpose: 'core_service', noticeVersion: version })
      .expect(204);
    const tries = (as: Member) =>
      api.call('post', '/me/birth-date', as, { birthDate: '1990-01-01' });
    expect(codeOf(await tries(again))).toBe('UNDERAGE');
    await api.db.query(`UPDATE users SET age_refused_at = now() - interval '31 days'`);
    await api.housekeeping().run();
    expect(await hash()).toBeNull();
    await tries(again).expect(204);
  });

  it('is not a way out of a suspension', async () => {
    const sent = await askCode();
    await api.db.query(`UPDATE users SET status = 'suspended'`);
    await api.call('post', '/me/deletion', me, { code: sent }).expect(202);
    await erase();
    expect(await statusOf()).toBe('deleted');
    const again = await api.signIn(me.phone);
    expect(await statusOf(again.id)).toBe('suspended');

    // Once an admin has lifted it, it stays lifted.
    await api
      .call('post', `/admin/accounts/${again.id}/actions`, await api.staff('admin'), {
        action: 'unsuspend',
        note: 'Checked it',
      })
      .expect(204);
    me = again;
    await leave();
    expect(await statusOf((await api.signIn(me.phone)).id)).toBe('onboarding');
  });
});
