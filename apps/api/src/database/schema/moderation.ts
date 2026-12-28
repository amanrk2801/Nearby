import { sql } from 'drizzle-orm';
import { boolean, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './identity.js';

export const staffUsers = pgTable('staff_users', {
  id: uuid()
    .primaryKey()
    .default(sql`uuidv7()`),
  email: text().notNull().unique(),
  role: text().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Audit trail. The API can add rows but not change them. */
export const moderationActions = pgTable('moderation_actions', {
  id: uuid()
    .primaryKey()
    .default(sql`uuidv7()`),
  staffId: uuid('staff_id').references(() => staffUsers.id),
  subjectId: uuid('subject_id')
    .notNull()
    .references(() => users.id),
  reportId: uuid('report_id'),
  action: text().notNull(),
  reason: text().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
