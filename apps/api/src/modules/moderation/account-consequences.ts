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

  /** Part of the transaction that records the decision, so neither can exist without the other. */
  async apply(tx: Transaction, userId: string, action: Action): Promise<void> {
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
      return;
    }
    if (action === 'unsuspend') {
      // Visible again only if the account is still complete, which follow() finds out.
      await tx.execute(sql`
        UPDATE users SET status = 'onboarding', updated_at = now()
        WHERE id = ${userId} AND status = 'suspended'`);
    }
    // The hold goes, unless another urgent report still waits.
    const urgent = `{${URGENT_REASONS.join(',')}}`;
    await tx.execute(sql`
      UPDATE users SET review_hold_at = NULL WHERE id = ${userId}
        AND (${action === 'release'} OR NOT EXISTS (
          SELECT 1 FROM reports r WHERE r.reported_id = ${userId}
            AND r.status IN ('open', 'in_review') AND r.reason = ANY (${urgent}::report_reason[])))`);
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
