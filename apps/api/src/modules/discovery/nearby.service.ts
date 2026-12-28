import { Inject, Injectable } from '@nestjs/common';
import {
  CELL_REFRESH_SECONDS,
  type NearbyMove,
  type NearbyRadius,
  type NearbySession,
  type NearbyStart,
} from '@nearby/contracts';
import type { Position } from '@nearby/geo';
import { and, eq, gt, sql } from 'drizzle-orm';
import { AppError } from '../../common/http/app-error.js';
import { DB, type Database } from '../../database/database.module.js';
import { activeSessions } from '../../database/schema/index.js';
import { RateLimiter } from '../../redis/rate-limiter.js';
import { LocationService } from '../location/location.service.js';
import { ConsentsService } from '../users/consents.service.js';
import { ServedDeck } from './served-deck.js';

const STARTS_PER_DAY = 40;

/** Nearby Mode: on only while someone chooses, for hours at most, and gone when it ends. */
@Injectable()
export class NearbyService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly consents: ConsentsService,
    private readonly location: LocationService,
    private readonly limiter: RateLimiter,
    private readonly served: ServedDeck,
  ) {}

  async status(userId: string): Promise<NearbySession | null> {
    const session = await this.live(userId);
    return session ? describe(session) : null;
  }

  /** Switches Nearby on, or replaces the settings of a running session. */
  async start(userId: string, input: NearbyStart): Promise<NearbySession> {
    await this.consents.require(userId, 'location_discovery');
    const running = await this.live(userId);
    if (running) {
      if (!same(running.cellCenter, input.cell)) this.tooSoon(running.cellUpdatedAt);
    } else {
      // Switching off and on again must not be a way around the wait.
      const movedAt = await this.location.leftAt(userId, input.cell);
      if (movedAt) this.tooSoon(movedAt);
    }
    await this.limiter.consume([
      { key: `nearby:start:${userId}`, max: STARTS_PER_DAY, windowSeconds: 86_400 },
    ]);
    await this.location.check(
      userId,
      input.cell,
      input.mocked ?? false,
      running ? { cell: running.cellCenter, at: running.cellUpdatedAt } : null,
    );
    // cell_updated_at moves only with the cell, so changing a setting does not reset the clock
    // that travel is measured against.
    const rows = await this.db.transaction(async (tx) => {
      // Waits for a withdrawal, suspension or hold that is being saved, then sees it.
      await tx.execute(sql`SELECT 1 FROM users WHERE id = ${userId} FOR SHARE`);
      const saved = await tx.execute(sql`
      INSERT INTO active_sessions (user_id, cell_center, radius_m, intents, expires_at)
      SELECT id, ${`SRID=4326;POINT(${input.cell.lng} ${input.cell.lat})`}::geography,
             ${input.radiusM}, ${`{${input.intents.join(',')}}`}::intent[],
             now() + make_interval(mins => ${input.durationMinutes})
      FROM users WHERE id = ${userId} AND status = 'active'
        AND EXISTS (SELECT 1 FROM consents c WHERE c.user_id = users.id
                    AND c.purpose = 'location_discovery' AND c.withdrawn_at IS NULL)
      ON CONFLICT (user_id) DO UPDATE SET
        session_id = uuidv7(), cell_center = excluded.cell_center, radius_m = excluded.radius_m,
        intents = excluded.intents, started_at = now(), expires_at = excluded.expires_at,
        reminded_at = NULL,
        cell_updated_at = CASE WHEN active_sessions.expires_at > now()
          AND ST_Equals(active_sessions.cell_center::geometry, excluded.cell_center::geometry)
          THEN active_sessions.cell_updated_at ELSE now() END
      RETURNING user_id`);
      return saved.rows;
    });
    await this.location.accepted(userId, input.cell);
    // The account may have been hidden or suspended a moment ago.
    if (rows.length === 0) throw new AppError('FORBIDDEN', 'Your account cannot do this yet');
    const session = await this.live(userId);
    if (!session) throw new AppError('NEARBY_INACTIVE', 'Nearby is off');
    return describe(session);
  }

  /** The phone moved to another cell. Staying in the same one costs nothing. */
  async move(userId: string, input: NearbyMove): Promise<void> {
    const session = await this.live(userId);
    if (!session) throw new AppError('NEARBY_INACTIVE', 'Nearby is off');
    if (same(session.cellCenter, input.cell)) return;
    this.tooSoon(session.cellUpdatedAt);
    await this.location.check(userId, input.cell, input.mocked ?? false, {
      cell: session.cellCenter,
      at: session.cellUpdatedAt,
    });
    await this.db
      .update(activeSessions)
      .set({ cellCenter: input.cell, cellUpdatedAt: sql`now()` })
      .where(
        and(eq(activeSessions.userId, userId), eq(activeSessions.sessionId, session.sessionId)),
      );
    await this.location.accepted(userId, input.cell);
  }

  /** Removes the cell from the database at once. */
  async stop(userId: string): Promise<void> {
    await this.db.delete(activeSessions).where(eq(activeSessions.userId, userId));
    await this.served.clear(userId);
  }

  private async live(userId: string) {
    const [session] = await this.db
      .select()
      .from(activeSessions)
      .where(and(eq(activeSessions.userId, userId), gt(activeSessions.expiresAt, sql`now()`)));
    return session;
  }

  private tooSoon(movedAt: Date): void {
    const wait = CELL_REFRESH_SECONDS - (Date.now() - movedAt.getTime()) / 1000;
    if (wait > 0) {
      throw new AppError('RATE_LIMITED', 'Your area was updated a moment ago', {
        retryAfterSeconds: Math.ceil(wait),
      });
    }
  }
}

const same = (a: Position, b: Position) => a.lat === b.lat && a.lng === b.lng;

const describe = (session: typeof activeSessions.$inferSelect): NearbySession => ({
  radiusM: session.radiusM as NearbyRadius,
  intents: session.intents,
  startedAt: session.startedAt.toISOString(),
  expiresAt: session.expiresAt.toISOString(),
});
