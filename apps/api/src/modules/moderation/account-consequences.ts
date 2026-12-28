import { Inject, Injectable } from '@nestjs/common';
import type { AccountAction, ReportDecision } from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';
import { lockPair, type Transaction } from '../../database/pair-lock.js';
import { MatchesService } from '../matches/matches.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { URGENT_REASONS } from '../safety/reports.service.js';
import { AccountStatusService } from '../users/account-status.service.js';

type Action = AccountAction['action'] | ReportDecision['action'];

/** What a decision by staff does to an account. The only place that suspends, bans or restores. */
@Injectable()
export class AccountConsequences {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly status: AccountStatusService,
    private readonly matches: MatchesService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimePublisher,
  ) {}

  /**
   * Part of the transaction that records the decision, so neither can exist without the other.
   * Returns the accounts it concerns, for `follow`: a person who deleted theirs may have come back.
   */
  async apply(tx: Transaction, userId: string, action: Action): Promise<string[]> {
    const returned = await this.applyToDeleted(tx, userId, action);
    if (returned) return returned;
    if (action === 'suspend' || action === 'ban') {
      const from = action === 'ban' ? `{onboarding,active,suspended}` : `{onboarding,active}`;
      await tx.execute(sql`
        UPDATE users SET status = ${action === 'ban' ? 'banned' : 'suspended'},
          review_hold_at = NULL, updated_at = now()
        WHERE id = ${userId} AND status = ANY (${from}::user_status[])`);
      if (action === 'ban') {
        await tx.execute(sql`
          UPDATE auth_sessions SET revoked_at = now()
          WHERE user_id = ${userId} AND revoked_at IS NULL`);
      }
      return [userId];
    }
    if (action === 'unsuspend') {
      // Visible again only if the account is still complete, which follow() finds out.
      await tx.execute(sql`
        UPDATE users SET status = 'onboarding', updated_at = now()
        WHERE id = ${userId} AND status = 'suspended'`);
      // Accounts this person deleted earlier must not bring the suspension back.
      await tx.execute(sql`
        UPDATE users old SET return_status = NULL FROM users u
        WHERE u.id = ${userId} AND old.phone_hmac = u.phone_hmac AND old.status = 'deleted'`);
    }
    // The hold goes, unless another urgent report still waits.
    const urgent = `{${URGENT_REASONS.join(',')}}`;
    await tx.execute(sql`
      UPDATE users SET review_hold_at = NULL WHERE id = ${userId}
        AND (${action === 'release'} OR NOT EXISTS (
          SELECT 1 FROM reports r WHERE r.reported_id = ${userId}
            AND r.status IN ('open', 'in_review') AND r.reason = ANY (${urgent}::report_reason[])))`);
    return [userId];
  }

  /**
   * A deleted account keeps its number's hash while a report waits. The decision settles what the
   * number gets on its return, and reaches a new account that already exists. Null if not deleted.
   */
  private async applyToDeleted(
    tx: Transaction,
    userId: string,
    action: Action,
  ): Promise<string[] | null> {
    const { rows } = await tx.execute<{ again: string | null }>(sql`
      SELECT (SELECT n.id FROM users n WHERE n.phone_hmac = u.phone_hmac AND n.status <> 'deleted'
              LIMIT 1) AS again
      FROM users u WHERE u.id = ${userId} AND u.status = 'deleted' FOR UPDATE OF u`);
    const [deleted] = rows;
    if (!deleted) return null;
    const closing = action === 'suspend' || action === 'ban';
    const settled = closing
      ? await tx.execute(sql`
          UPDATE users SET return_status = 'suspended', review_hold_at = NULL
          WHERE id = ${userId} AND phone_hmac IS NOT NULL RETURNING id`)
      : await tx.execute(sql`
          UPDATE users SET review_hold_at = NULL, phone_hmac = CASE
            WHEN return_status IS NOT NULL OR age_refused_at IS NOT NULL THEN phone_hmac END
          WHERE id = ${userId} AND review_hold_at IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM reports r WHERE r.reported_id = ${userId}
              AND r.status IN ('open', 'in_review')) RETURNING id`);
    if (settled.rows.length === 0 || deleted.again === null) return [];
    return this.apply(tx, deleted.again, action);
  }

  /**
   * After it is saved. If this stops halfway the person is still hidden and locked out, because
   * every query and request checks the status.
   */
  async follow(userId: string, action: Action): Promise<void> {
    await this.status.refresh(userId);
    await this.realtime.recheck(userId);
    if (action === 'warn') await this.notifications.add(userId, 'warning');
    if (action === 'ban') await this.endMatches(userId);
  }

  private async endMatches(userId: string): Promise<void> {
    const { rows } = await this.db.execute<{ other_id: string }>(sql`
      SELECT CASE WHEN user_a = ${userId} THEN user_b ELSE user_a END AS other_id
      FROM matches WHERE (user_a = ${userId} OR user_b = ${userId}) AND ended_at IS NULL`);
    for (const { other_id: otherId } of rows) {
      const matchId = await this.db.transaction(async (tx) => {
        await lockPair(tx, userId, otherId);
        return this.matches.end(tx, userId, otherId, 'moderation', null);
      });
      if (matchId) await this.realtime.publish([otherId], 'match:ended', { matchId });
    }
  }
}
