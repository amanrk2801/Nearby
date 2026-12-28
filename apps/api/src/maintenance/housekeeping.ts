import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../database/database.module.js';

/** Removes records that have passed their purpose. Periods: docs/database/schema.md. */
@Injectable()
export class Housekeeping {
  constructor(@Inject(DB) private readonly db: Database) {}

  async run(): Promise<void> {
    await this.db.execute(sql`
      DELETE FROM auth_sessions
      WHERE revoked_at < now() - interval '90 days' OR expires_at < now() - interval '90 days'`);
    // Nobody is shown after expiry anyway. This removes the cell itself.
    await this.db.execute(sql`DELETE FROM active_sessions WHERE expires_at <= now()`);
    // After this the person can be suggested again.
    await this.db.execute(sql`
      DELETE FROM swipes WHERE direction = 'pass' AND created_at < now() - interval '30 days'`);
    await this.db.execute(sql`
      DELETE FROM risk_signals WHERE created_at < now() - interval '90 days'`);
  }
}
