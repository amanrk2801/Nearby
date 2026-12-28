import { Inject, Injectable } from '@nestjs/common';
import { DB, type Database } from '../../database/database.module.js';
import { riskSignals } from '../../database/schema/index.js';

export type RiskKind = 'mock_location' | 'implausible_travel' | 'too_many_cells';

/** Remembers signs of location faking. Never pass or store a position here. */
@Injectable()
export class RiskService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async record(userId: string, kind: RiskKind): Promise<void> {
    await this.db.insert(riskSignals).values({ userId, kind });
  }
}
