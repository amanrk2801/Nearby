import { Inject, Injectable } from '@nestjs/common';
import type { Match, SwipeDirection } from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import { lockPair } from '../../database/pair-lock.js';
import { RateLimiter } from '../../redis/rate-limiter.js';
import { ServedDeck } from '../discovery/served-deck.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RealtimePublisher } from '../realtime/realtime.publisher.js';
import { MatchesService } from '../matches/matches.service.js';

const LIKES_PER_DAY = 100;

@Injectable()
export class SwipesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly served: ServedDeck,
    private readonly limiter: RateLimiter,
    private readonly matches: MatchesService,
    private readonly realtime: RealtimePublisher,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Records an answer to a card. Returns the match when both have liked each other. Safe to repeat:
   * the first answer counts, and repeating a like that matched returns the match again.
   */
  async swipe(userId: string, targetId: string, direction: SwipeDirection): Promise<Match | null> {
    const sharedIntents = await this.served.find(userId, targetId);
    if (!sharedIntents) throw gone();
    if (direction === 'like') {
      await this.limiter.consume([
        { key: `like:${userId}`, max: LIKES_PER_DAY, windowSeconds: 86_400 },
      ]);
    }
    const created = await this.db.transaction(async (tx) => {
      await lockPair(tx, userId, targetId);
      const { rows } = await tx.execute<{ liked_me: boolean }>(sql`
        SELECT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_id = ${targetId}
                       AND s.target_id = ${userId} AND s.direction = 'like') AS liked_me
        FROM users WHERE id = ${targetId} AND status = 'active'
          AND NOT EXISTS (SELECT 1 FROM blocks b
                          WHERE (b.blocker_id = ${userId} AND b.blocked_id = ${targetId})
                             OR (b.blocker_id = ${targetId} AND b.blocked_id = ${userId}))`);
      const [target] = rows;
      if (!target) throw gone();
      const added = await tx.execute(sql`
        INSERT INTO swipes (swiper_id, target_id, direction)
        VALUES (${userId}, ${targetId}, ${direction}) ON CONFLICT DO NOTHING RETURNING 1`);
      if (added.rows.length > 0 && direction === 'like' && target.liked_me) {
        return this.matches.create(tx, userId, targetId, sharedIntents);
      }
      return null;
    });
    if (created !== null) {
      await this.realtime.publish([userId, targetId], 'match:new', { matchId: created });
      await this.notifications.add(targetId, 'match', created);
    }
    if (direction === 'pass') return null;
    const matchId = await this.matches.between(userId, targetId);
    return matchId === null ? null : this.matches.find(userId, matchId);
  }
}

/** The same answer for never served, blocked, suspended and deleted. */
const gone = () => new AppError('NOT_FOUND', 'This person is no longer available');
