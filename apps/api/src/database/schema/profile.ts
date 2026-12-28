import { boolean, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './identity.js';

export const gender = pgEnum('gender', ['woman', 'man', 'nonbinary']);

/** What other people may be shown, except where a column says otherwise. */
export const userProfiles = pgTable('user_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  displayName: text('display_name').notNull(),
  gender: gender().notNull(),
  bio: text(),
  occupation: text(),
  /** False hides the occupation from everyone else. */
  showOccupation: boolean('show_occupation').notNull().default(true),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
