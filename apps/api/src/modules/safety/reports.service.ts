import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ReportReason, ReportRequest } from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { responseDue, RESPONSE_POLICY } from '../../config/policies.js';
import { DB, type Database } from '../../database/database.module.js';
import { pair, type Transaction } from '../../database/pair-lock.js';
import { RateLimiter } from '../../redis/rate-limiter.js';
import { StorageService } from '../../storage/storage.service.js';
import { ServedDeck } from '../discovery/served-deck.js';
import { photoKeys } from '../media/photo-keys.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { BlocksService } from './blocks.service.js';

/** These cannot wait for the next working day. */
export const URGENT_REASONS: readonly ReportReason[] = [
  'intimate_imagery',
  'underage',
  'threat_or_violence',
];
const MESSAGES_KEPT = 100;
const REPORTS_PER_DAY = 20;

/** What moderators see. Copied at the time, so that nothing done afterwards can remove it. */
export interface Evidence {
  profile: { displayName: string; gender: string; bio: string | null; occupation: string | null };
  /** Keys in the photos bucket, separate from the person's own files. */
  photos: string[];
  /** The latest messages between the two, oldest first. */
  messages: { seq: number; fromReporter: boolean; body: string; sentAt: string }[];
  /** Past the daily number. Still queued, but worth knowing. */
  frequentReporter: boolean;
}

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly storage: StorageService,
    private readonly served: ServedDeck,
    private readonly limiter: RateLimiter,
    private readonly blocks: BlocksService,
    private readonly realtime: RealtimePublisher,
  ) {}

  async report(userId: string, request: ReportRequest): Promise<void> {
    const conversationId = await this.relation(userId, request.userId);
    if (!(await this.isWaiting(userId, request))) await this.save(userId, request, conversationId);
    // Only after the evidence is safe.
    if (request.block) await this.blocks.block(userId, request.userId);
  }

  /** The same report again adds nothing, and very many of them would bury everybody else's. */
  private async isWaiting(userId: string, request: ReportRequest): Promise<boolean> {
    const { rows } = await this.db.execute(sql`
      SELECT 1 FROM reports WHERE reporter_id = ${userId} AND reported_id = ${request.userId}
        AND reason = ${request.reason} AND status IN ('open', 'in_review') LIMIT 1`);
    return rows.length > 0;
  }

  private async save(
    userId: string,
    request: ReportRequest,
    conversationId: string | null,
  ): Promise<void> {
    const id = randomUUID();
    const evidence = await this.collect(id, userId, request.userId, conversationId);
    const urgent = URGENT_REASONS.includes(request.reason) && !evidence.frequentReporter;
    const held = await this.db.transaction(async (tx) => {
      const held = urgent && (await this.hold(tx, userId, request.userId));
      await tx.execute(sql`
        INSERT INTO reports (id, reporter_id, reported_id, conversation_id, reason, details,
                             evidence, due_at, policy_version)
        VALUES (${id}, ${userId}, ${request.userId}, ${conversationId}, ${request.reason},
                ${request.details ?? null}, ${JSON.stringify(evidence)}::jsonb,
                ${responseDue(request.reason)}, ${RESPONSE_POLICY.version})`);
      return held;
    });
    if (held) await this.realtime.recheck(request.userId);
    if (urgent) {
      // Production alerts on this line.
      this.logger.error({ reportId: id, reason: request.reason }, 'Urgent report');
    }
  }

  /**
   * Hides an account until a moderator has looked. This could be used against people, so it takes
   * a reporter in good standing: not hidden or suspended themselves, no earlier urgent
   * report about this person, and none about anybody that was dismissed. Their report is still saved.
   */
  private async hold(tx: Transaction, reporterId: string, reportedId: string): Promise<boolean> {
    const urgent = `{${URGENT_REASONS.join(',')}}`;
    const { rows } = await tx.execute(sql`
      UPDATE users SET review_hold_at = now(), status = 'onboarding', updated_at = now()
      WHERE id = ${reportedId} AND review_hold_at IS NULL AND status IN ('onboarding', 'active')
        AND EXISTS (SELECT 1 FROM users me WHERE me.id = ${reporterId} AND me.status = 'active')
        AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.reporter_id = ${reporterId}
          AND r.reason = ANY (${urgent}::report_reason[])
          AND (r.reported_id = ${reportedId}
               OR (r.status = 'dismissed' AND r.created_at > now() - interval '90 days')))
      RETURNING id`);
    if (rows.length === 0) return false;
    await tx.execute(sql`DELETE FROM active_sessions WHERE user_id = ${reportedId}`);
    return true;
  }

  /** The conversation, if they ever matched. Throws unless the reporter has met this person here. */
  private async relation(userId: string, targetId: string): Promise<string | null> {
    const [low, high] = pair(userId, targetId);
    const { rows } = await this.db.execute<{ id: string }>(sql`
      SELECT c.id FROM matches m JOIN conversations c ON c.match_id = m.id
      WHERE m.user_a = ${low} AND m.user_b = ${high}`);
    if (rows[0]) return rows[0].id;
    if (userId !== targetId && (await this.served.find(userId, targetId))) return null;
    throw new AppError('NOT_FOUND', 'This person is no longer available');
  }

  private async collect(
    reportId: string,
    reporterId: string,
    reportedId: string,
    conversationId: string | null,
  ): Promise<Evidence> {
    const { rows: profiles } = await this.db.execute<Evidence['profile']>(sql`
      SELECT display_name AS "displayName", gender, bio, occupation
      FROM user_profiles WHERE user_id = ${reportedId}`);
    const [profile] = profiles;
    if (!profile) throw new AppError('NOT_FOUND', 'This person is no longer available');

    const { rows: photos } = await this.db.execute<{ key: string }>(sql`
      SELECT storage_key AS key FROM user_photos
      WHERE user_id = ${reportedId} AND status = 'approved' ORDER BY position`);
    const copies = await Promise.all(
      photos.map(async ({ key }, i) => {
        const copy = `evidence/${reportId}/${i}.jpg`;
        try {
          await this.storage.copy('photos', photoKeys(key).large, copy);
          return copy;
        } catch (error) {
          // A missing picture must not stop somebody from reporting.
          this.logger.error({ err: error, reportId }, 'Evidence photo could not be copied');
          return null;
        }
      }),
    );
    const { rows: messages } = await this.db.execute<{
      seq: string;
      sender_id: string;
      body: string;
      at: string;
    }>(sql`
      SELECT seq, sender_id, body, created_at::text AS at FROM messages
      WHERE conversation_id = ${conversationId} AND type = 'text'
      ORDER BY seq DESC LIMIT ${MESSAGES_KEPT}`);
    return {
      profile,
      photos: copies.filter((key) => key !== null),
      messages: messages.reverse().map((message) => ({
        seq: Number(message.seq),
        fromReporter: message.sender_id === reporterId,
        body: message.body,
        sentAt: new Date(message.at).toISOString(),
      })),
      frequentReporter: await this.isFrequent(reporterId),
    };
  }

  private async isFrequent(userId: string): Promise<boolean> {
    try {
      await this.limiter.consume([
        { key: `report:${userId}`, max: REPORTS_PER_DAY, windowSeconds: 86_400 },
      ]);
      return false;
    } catch {
      // Too many, or Redis is unavailable. Reports are never refused for either.
      return true;
    }
  }
}
