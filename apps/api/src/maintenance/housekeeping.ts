import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { PushQueue } from '../modules/notifications/push-queue.js';
import { RealtimePublisher } from '../modules/realtime/realtime.publisher.js';
import { DB, type Database } from '../database/database.module.js';

const REMIND_BEFORE = '10 minutes';

/** Removes records that have passed their purpose. Periods: docs/database/schema.md. */
@Injectable()
export class Housekeeping {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly realtime: RealtimePublisher,
    private readonly push: PushQueue,
  ) {}

  async run(): Promise<void> {
    await this.db.execute(sql`
      DELETE FROM auth_sessions
      WHERE revoked_at < now() - interval '90 days' OR expires_at < now() - interval '90 days'`);
    // Nobody is shown after expiry anyway. This removes the cell itself.
    const { rows: ended } = await this.db.execute<{ id: string }>(sql`
      DELETE FROM active_sessions WHERE expires_at <= now() RETURNING user_id AS id`);
    await this.realtime.publish(
      ended.map((session) => session.id),
      'nearby:expired',
      {},
    );
    const { rows: ending } = await this.db.execute<{ id: string }>(sql`
      UPDATE active_sessions SET reminded_at = now()
      WHERE reminded_at IS NULL AND expires_at <= now() + ${REMIND_BEFORE}::interval
      RETURNING user_id AS id`);
    for (const { id } of ending) await this.push.add({ userId: id, kind: 'nearby_ending' });
    // After this the person can be suggested again.
    await this.db.execute(sql`
      DELETE FROM swipes WHERE direction = 'pass' AND created_at < now() - interval '30 days'`);
    await this.db.execute(sql`
      DELETE FROM risk_signals WHERE created_at < now() - interval '90 days'`);
    await this.db.execute(sql`
      DELETE FROM notifications WHERE created_at < now() - interval '90 days'`);
  }
}
