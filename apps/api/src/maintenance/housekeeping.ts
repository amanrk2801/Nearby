import { Inject, Injectable, Logger } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { PushQueue } from '../modules/notifications/push-queue.js';
import { RealtimePublisher } from '../modules/realtime/realtime.publisher.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { DB, type Database } from '../database/database.module.js';

const REMIND_BEFORE = '10 minutes';

/** Removes records that have passed their purpose. Periods: docs/database/schema.md. */
@Injectable()
export class Housekeeping {
  private readonly logger = new Logger(Housekeeping.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(ENV) private readonly env: Env,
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
    // A number that was refused for age, and deleted its account, may try again after this.
    await this.db.execute(sql`
      UPDATE users SET age_refused_at = NULL, phone_hmac = CASE
        WHEN return_status IS NOT NULL OR review_hold_at IS NOT NULL THEN phone_hmac END
      WHERE status = 'deleted'
        AND age_refused_at < now() - make_interval(days => ${this.env.AGE_RETRY_DAYS})`);
    // Somebody who closed the selfie page and never came back.
    await this.db.execute(sql`
      UPDATE verifications SET status = 'expired', decided_at = now()
      WHERE status = 'pending' AND created_at < now() - interval '1 day'`);
    const { rows: late } = await this.db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM reports WHERE status IN ('open', 'in_review') AND due_at < now()`);
    // Production alerts on this line.
    if (late[0]?.n) this.logger.error({ reports: late[0].n }, 'Reports are past their deadline');
  }
}
