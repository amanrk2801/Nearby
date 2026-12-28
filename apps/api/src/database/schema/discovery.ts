import { sql } from 'drizzle-orm';
import { integer, pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './identity.js';
import { geographyPoint } from './types.js';

export const intent = pgEnum('intent', ['dating', 'friendship', 'conversation']);

/** UNLOGGED in the migration. Holds a grid-cell centre, never a device position. */
export const activeSessions = pgTable('active_sessions', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  sessionId: uuid('session_id')
    .notNull()
    .default(sql`uuidv7()`),
  cellCenter: geographyPoint('cell_center').notNull(),
  radiusM: integer('radius_m').notNull(),
  intents: intent().array().notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  cellUpdatedAt: timestamp('cell_updated_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  /** When the person was told that it is about to end. */
  remindedAt: timestamp('reminded_at', { withTimezone: true }),
});
