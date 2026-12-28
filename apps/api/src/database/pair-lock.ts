import { sql } from 'drizzle-orm';
import type { Database } from './database.module.js';

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** One row per pair, whoever comes first: see the matches table. */
export const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

/**
 * Makes everything that happens between two people happen one after another. Without it, two likes
 * at the same instant make no match, and a match can appear just after a block. Held until the
 * transaction ends. Take at most one per transaction, so that none wait for each other in a circle.
 */
export async function lockPair(tx: Transaction, a: string, b: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${pair(a, b).join(':')}, 0))`);
}
