import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DB, type Database } from '../../database/database.module.js';
import { riskSignals } from '../../database/schema/index.js';

export type RiskKind =
  | 'mock_location'
  | 'implausible_travel'
  | 'too_many_cells'
  /** Seen in many places without answering any cards. */
  | 'scanning'
  /** Back and forth between the same few cells, as when testing where someone appears. */
  | 'edge_crossing'
  /** The same person kept turning up from different places and was never answered. */
  | 'following'
  /** A picture that another account uses too. */
  | 'duplicate_photo'
  /** Links or payment details early in several conversations. */
  | 'risky_messages'
  /** The same text to many people. */
  | 'repeated_message';

/** One of these is enough to slow an account down. */
const CLEAR = ['scanning', 'edge_crossing', 'following'];
/** Each of these also happens to honest people, so it takes several. */
const FAINT = ['mock_location', 'implausible_travel', 'too_many_cells'];

/** Remembers signs of misuse for moderators. Never pass or store a position or a message here. */
@Injectable()
export class RiskService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async record(userId: string, kind: RiskKind): Promise<void> {
    await this.db.insert(riskSignals).values({ userId, kind });
  }

  /** Whether this account looks like it is searching for people's positions. */
  async looksLikeScanning(userId: string): Promise<boolean> {
    const list = (kinds: string[]) => `{${kinds.join(',')}}`;
    const { rows } = await this.db.execute<{ yes: boolean }>(sql`
      SELECT count(*) FILTER (WHERE kind = ANY (${list(CLEAR)}::text[])) >= 1
          OR count(*) FILTER (WHERE kind = ANY (${list(FAINT)}::text[])) >= 3 AS yes
      FROM risk_signals WHERE user_id = ${userId} AND created_at > now() - interval '24 hours'`);
    return rows[0]?.yes ?? false;
  }
}
