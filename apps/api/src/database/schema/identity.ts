import { sql } from 'drizzle-orm';
import { date, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { bytea } from './types.js';

export const userStatus = pgEnum('user_status', [
  'onboarding',
  'active',
  'suspended',
  'banned',
  'deleted',
]);

const id = () =>
  uuid()
    .primaryKey()
    .default(sql`uuidv7()`);

/** Private. Never return a row from this table to another user. */
export const users = pgTable('users', {
  id: id(),
  phoneE164: text('phone_e164').unique(),
  /** Null once the account is deleted, unless the number must still be recognised. */
  phoneHmac: bytea('phone_hmac'),
  birthDate: date('birth_date'),
  ageRefusedAt: timestamp('age_refused_at', { withTimezone: true }),
  /** Hidden until a moderator has looked at an urgent report. */
  reviewHoldAt: timestamp('review_hold_at', { withTimezone: true }),
  /** Only on a deleted account: what the same number gets when it returns. */
  returnStatus: userStatus('return_status'),
  status: userStatus().notNull().default('onboarding'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const authSessions = pgTable('auth_sessions', {
  id: id(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  refreshHash: bytea('refresh_hash').notNull().unique(),
  prevRefreshHash: bytea('prev_refresh_hash'),
  rotatedAt: timestamp('rotated_at', { withTimezone: true }),
  deviceLabel: text('device_label'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
});

export const consents = pgTable('consents', {
  id: id(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  purpose: text().notNull(),
  noticeVersion: text('notice_version').notNull(),
  grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
});

/** The three stages are explained in docs/architecture/security-privacy.md. */
export const deletionRequests = pgTable('deletion_requests', {
  id: id(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  executeAfter: timestamp('execute_after', { withTimezone: true }).notNull(),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  retentionHandledAt: timestamp('retention_handled_at', { withTimezone: true }),
  contentErasedAt: timestamp('content_erased_at', { withTimezone: true }),
  personalDataErasedAt: timestamp('personal_data_erased_at', { withTimezone: true }),
  policyVersion: text('policy_version'),
});
