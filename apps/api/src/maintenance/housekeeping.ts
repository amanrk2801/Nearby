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
  }
}
