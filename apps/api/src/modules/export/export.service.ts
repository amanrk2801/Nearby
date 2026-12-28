import { Inject, Injectable } from '@nestjs/common';
import type { Export } from '@nearby/contracts';
import { type SQL, sql } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';
import { StorageService } from '../../storage/storage.service.js';
import { photoKeys } from '../media/photo-keys.js';

/** More than anyone writes in years, and still a file that a phone can open. */
const MESSAGES_MAX = 20_000;
const iso = (text: string) => new Date(text).toISOString();
const isoOrNull = (text: string | null) => (text === null ? null : iso(text));

/**
 * A copy of what we hold about one person. Leaves out what others wrote, who swiped on them, that
 * somebody reported them, and automatic risk signals, which would teach people how to avoid them.
 * People they are no longer matched with have no name here. Whether these choices are right is a
 * question for the lawyer (L2).
 */
@Injectable()
export class ExportService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly storage: StorageService,
  ) {}

  async make(userId: string): Promise<Export> {
    const all = async <T extends Record<string, unknown>>(query: SQL) =>
      (await this.db.execute<T>(query)).rows;
    const me = sql`${userId}::uuid`;
    const other = sql`CASE WHEN m.user_a = ${me} THEN m.user_b ELSE m.user_a END`;

    const [account] = await all<{
      phone: string;
      birth_date: string | null;
      status: string;
      at: string;
      refused: string | null;
    }>(sql`SELECT phone_e164 AS phone, birth_date::text AS birth_date, status, created_at::text AS at,
             age_refused_at::text AS refused
           FROM users WHERE id = ${me}`);
    if (!account) throw new Error('Account not found');
    const [profile] = await all<NonNullable<Export['profile']>>(sql`
      SELECT display_name AS "displayName", gender, bio, occupation,
             verified_at IS NOT NULL AS verified
      FROM user_profiles WHERE user_id = ${me}`);
    const [preferences] = await all<{ value: Record<string, unknown> }>(sql`
      SELECT to_jsonb(p) - 'user_id' - 'updated_at' AS value FROM user_preferences p
      WHERE user_id = ${me}`);
    const agreements = await all<{
      purpose: string;
      version: string;
      at: string;
      end: string | null;
    }>(
      sql`SELECT purpose, notice_version AS version, granted_at::text AS at, withdrawn_at::text AS end
          FROM consents WHERE user_id = ${me} ORDER BY granted_at`,
    );
    const interests = await all<{ label: string }>(sql`
      SELECT label FROM user_interests u JOIN interests i ON i.id = u.interest_id
      WHERE u.user_id = ${me} ORDER BY label`);
    const photos = await all<{
      key: string;
      status: string;
      reason: string | null;
      ready: boolean;
      at: string;
    }>(sql`
      SELECT storage_key AS key, status, rejection_reason AS reason, processed_at IS NOT NULL AS ready, created_at::text AS at
      FROM user_photos WHERE user_id = ${me} ORDER BY position`);
    const matches = await all<{ who: string | null; at: string; end: string | null }>(sql`
      SELECT CASE WHEN m.ended_at IS NULL THEN p.display_name END AS who,
             m.created_at::text AS at, m.ended_at::text AS end
      FROM matches m LEFT JOIN user_profiles p ON p.user_id = ${other}
      WHERE m.user_a = ${me} OR m.user_b = ${me} ORDER BY m.created_at`);
    const messages = await all<{ who: string | null; body: string; at: string }>(sql`
      SELECT CASE WHEN m.ended_at IS NULL THEN p.display_name END AS who, t.body, t.created_at::text AS at
      FROM messages t JOIN conversations c ON c.id = t.conversation_id
      JOIN matches m ON m.id = c.match_id
      LEFT JOIN user_profiles p ON p.user_id = ${other}
      WHERE t.sender_id = ${me} ORDER BY t.created_at DESC LIMIT ${MESSAGES_MAX + 1}`);
    const [swipes] = await all<{ likes: number; passes: number }>(sql`
      SELECT count(*) FILTER (WHERE direction = 'like')::int AS likes,
             count(*) FILTER (WHERE direction = 'pass')::int AS passes
      FROM swipes WHERE swiper_id = ${me}`);
    const blocked = await all<{ who: string | null; at: string }>(sql`
      SELECT b.blocked_name AS who, b.created_at::text AS at FROM blocks b
      WHERE b.blocker_id = ${me} ORDER BY b.created_at`);
    const reports = await all<{
      reason: string;
      details: string | null;
      status: string;
      at: string;
    }>(sql`SELECT reason, details,
             CASE WHEN status IN ('open', 'in_review') THEN 'open' ELSE 'closed' END AS status, created_at::text AS at FROM reports
           WHERE reporter_id = ${me} ORDER BY created_at`);
    const devices = await all<{ name: string | null; at: string; used: string }>(sql`
      SELECT device_label AS name, created_at::text AS at, last_used_at::text AS used
      FROM auth_sessions WHERE user_id = ${me} ORDER BY created_at`);
    const checks = await all<{ status: string; at: string }>(sql`
      SELECT status, created_at::text AS at FROM verifications
      WHERE user_id = ${me} ORDER BY created_at`);
    const decisions = await all<{ action: string; at: string }>(sql`
      SELECT action, created_at::text AS at FROM moderation_actions
      WHERE subject_id = ${me} AND action IN ('warn', 'suspend', 'unsuspend', 'ban')
      ORDER BY created_at`);
    const notifications = await all<{ type: string; at: string }>(sql`
      SELECT type, created_at::text AS at FROM notifications WHERE user_id = ${me}
      ORDER BY created_at`);
    const pushDevices = await all<{ platform: string; at: string }>(sql`
      SELECT platform, updated_at::text AS at FROM push_tokens WHERE user_id = ${me}`);
    const deletions = await all<{ at: string; end: string | null }>(sql`
      SELECT requested_at::text AS at, cancelled_at::text AS end FROM deletion_requests
      WHERE user_id = ${me} ORDER BY requested_at`);
    const [nearby] = await all<{ lat: number; lng: number; at: string; end: string }>(sql`
      SELECT ST_Y(cell_center::geometry) AS lat, ST_X(cell_center::geometry) AS lng,
             started_at::text AS at, expires_at::text AS end
      FROM active_sessions WHERE user_id = ${me} AND expires_at > now()`);

    return {
      madeAt: new Date().toISOString(),
      account: {
        phone: account.phone,
        birthDate: account.birth_date,
        status: account.status,
        createdAt: iso(account.at),
        refusedForAgeAt: isoOrNull(account.refused),
      },
      agreements: agreements.map((a) => ({
        purpose: a.purpose,
        noticeVersion: a.version,
        grantedAt: iso(a.at),
        withdrawnAt: isoOrNull(a.end),
      })),
      profile: profile ?? null,
      interests: interests.map(({ label }) => label),
      preferences: preferences?.value ?? null,
      photos: await Promise.all(
        photos.map(async (photo) => ({
          url: photo.ready
            ? await this.storage.viewLink('photos', photoKeys(photo.key).large)
            : null,
          state: photo.status,
          rejectedBecause: photo.reason,
          addedAt: iso(photo.at),
        })),
      ),
      matches: matches.map((m) => ({ with: m.who, at: iso(m.at), endedAt: isoOrNull(m.end) })),
      messagesSent: messages
        .slice(0, MESSAGES_MAX)
        .map((message) => ({ to: message.who, text: message.body, at: iso(message.at) })),
      olderMessagesLeftOut: messages.length > MESSAGES_MAX,
      swipes: swipes ?? { likes: 0, passes: 0 },
      blocked: blocked.map((b) => ({ who: b.who, at: iso(b.at) })),
      reportsMade: reports.map((report) => ({ ...report, at: iso(report.at) })),
      devices: devices.map((d) => ({
        name: d.name,
        signedInAt: iso(d.at),
        lastUsedAt: iso(d.used),
      })),
      notifications: notifications.map((n) => ({ type: n.type, at: iso(n.at) })),
      pushDevices: pushDevices.map((d) => ({ platform: d.platform, at: iso(d.at) })),
      deletionRequests: deletions.map((d) => ({ at: iso(d.at), cancelledAt: isoOrNull(d.end) })),
      photoChecks: checks.map((check) => ({ status: check.status, at: iso(check.at) })),
      decisionsByOurTeam: decisions.map((d) => ({ action: d.action, at: iso(d.at) })),
      nearby: nearby
        ? {
            cell: { lat: nearby.lat, lng: nearby.lng },
            startedAt: iso(nearby.at),
            expiresAt: iso(nearby.end),
          }
        : null,
    };
  }
}
