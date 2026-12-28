import { Inject, Injectable } from '@nestjs/common';
import type { BlockedPerson } from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';
import { lockPair } from '../../database/pair-lock.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { ServedDeck } from '../discovery/served-deck.js';
import { MatchesService } from '../matches/matches.service.js';

@Injectable()
export class BlocksService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly matches: MatchesService,
    private readonly served: ServedDeck,
    private readonly realtime: RealtimePublisher,
  ) {}

  /**
   * Ends everything between the two: discovery, swipes, match and chat. Says nothing about whether
   * the account exists, and the other person is never told.
   */
  async block(userId: string, targetId: string): Promise<void> {
    if (userId === targetId) return;
    const served = (await this.served.find(userId, targetId)) !== null;
    const ended = await this.db.transaction(async (tx) => {
      await lockPair(tx, userId, targetId);
      await tx.execute(sql`
        INSERT INTO blocks (blocker_id, blocked_id, blocked_name)
        SELECT ${userId}, u.id, CASE WHEN ${served}::boolean OR EXISTS (
            SELECT 1 FROM matches m WHERE m.ended_at IS NULL
              AND m.user_a = least(u.id, ${userId}::uuid)
              AND m.user_b = greatest(u.id, ${userId}::uuid))
          THEN p.display_name END
        FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
        WHERE u.id = ${targetId} AND u.status <> 'deleted'
        ON CONFLICT DO NOTHING`);
      return this.matches.end(tx, userId, targetId, 'blocked', userId);
    });
    // To the other person this looks the same as being unmatched.
    if (ended) await this.realtime.publish([userId, targetId], 'match:ended', { matchId: ended });
  }

  /** Lets them see each other again. A match that ended stays ended. */
  async unblock(userId: string, targetId: string): Promise<void> {
    await this.db.execute(sql`
      DELETE FROM blocks WHERE blocker_id = ${userId} AND blocked_id = ${targetId}`);
  }

  /** With names from the time of blocking: nothing here says how the person is doing now. */
  async list(userId: string): Promise<BlockedPerson[]> {
    const { rows } = await this.db.execute<{ id: string; name: string | null; at: string }>(sql`
      SELECT b.blocked_id AS id, b.blocked_name AS name, b.created_at::text AS at FROM blocks b
      WHERE b.blocker_id = ${userId} ORDER BY b.created_at DESC LIMIT 500`);
    return rows.map((row) => ({
      userId: row.id,
      displayName: row.name ?? 'Someone you blocked',
      blockedAt: new Date(row.at).toISOString(),
    }));
  }
}
