import { Inject, Injectable } from '@nestjs/common';
import type { Card, DistanceBand, Intent } from '@nearby/contracts';
import type { Pool } from 'pg';
import { AppError } from '../../common/http/app-error.js';
import { PG_POOL } from '../../database/database.module.js';
import { RateLimiter } from '../../redis/rate-limiter.js';
import { PeopleService } from '../profiles/people.service.js';
import { DISCOVERY_QUERY } from './discovery-query.js';
import { ServedDeck } from './served-deck.js';

const BANDS: DistanceBand[] = ['very_close', 'walking_distance', 'wider_area'];

@Injectable()
export class DiscoveryService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly limiter: RateLimiter,
    private readonly people: PeopleService,
    private readonly served: ServedDeck,
  ) {}

  /** The next cards. Both people's choices apply, so nobody sees a person who could not see them. */
  async deck(userId: string, exclude: string[]): Promise<Card[]> {
    const { rows: sessions } = await this.pool.query<{ seed: string }>(
      `SELECT hashtextextended(session_id::text, 0)::text AS seed
       FROM active_sessions WHERE user_id = $1 AND expires_at > now()`,
      [userId],
    );
    const [session] = sessions;
    if (!session) throw new AppError('NEARBY_INACTIVE', 'Switch Nearby on to see people');
    await this.limiter.consume([{ key: `deck:${userId}`, max: 30, windowSeconds: 600 }]);

    const { rows } = await this.pool.query<{
      user_id: string;
      distance_band: number;
      shared_intents: Intent[];
    }>(DISCOVERY_QUERY, [userId, exclude, session.seed]);
    const people = await this.people.describe(
      userId,
      rows.map((row) => row.user_id),
    );
    const cards = rows.flatMap((row): Card[] => {
      const person = people.get(row.user_id);
      const distance = BANDS[row.distance_band];
      // Gone since the query: hidden, or without an approved photo.
      if (!person || !distance || person.photos.length === 0) return [];
      return [{ ...person, sharedIntents: row.shared_intents, distance }];
    });
    await this.served.add(userId, cards);
    return cards;
  }
}
