import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { intent } from './discovery.js';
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

export const photoStatus = pgEnum('photo_status', ['pending', 'approved', 'rejected']);

/** Never show a photo to anyone but its owner unless its status is `approved`. */
export const userPhotos = pgTable('user_photos', {
  id: uuid()
    .primaryKey()
    .default(sql`uuidv7()`),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  storageKey: text('storage_key').notNull().unique(),
  position: smallint().notNull(),
  status: photoStatus().notNull().default('pending'),
  rejectionReason: text('rejection_reason'),
  blurhash: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }),
  processedAt: timestamp('processed_at', { withTimezone: true }),
  /** What it looks like, for finding copies. See photo-fingerprint.ts. */
  fingerprint: bigint({ mode: 'bigint' }),
  /** When a selfie check matched the person to this photo. */
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
});

/** Files still to be erased. Filled by a trigger when a photo row is deleted. */
export const photoErasures = pgTable('photo_erasures', {
  storageKey: text('storage_key').primaryKey(),
  /** Set when the original upload must be erased too. */
  photoId: uuid('photo_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const interests = pgTable('interests', {
  id: smallint().primaryKey().generatedAlwaysAsIdentity(),
  slug: text().notNull().unique(),
  label: text().notNull(),
  isActive: boolean('is_active').notNull().default(true),
});

export const userInterests = pgTable(
  'user_interests',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    interestId: smallint('interest_id')
      .notNull()
      .references(() => interests.id),
  },
  (table) => [primaryKey({ columns: [table.userId, table.interestId] })],
);

export const userPreferences = pgTable('user_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  intents: intent().array().notNull(),
  interestedIn: gender('interested_in').array().notNull(),
  ageMin: smallint('age_min').notNull().default(18),
  ageMax: smallint('age_max').notNull().default(40),
  visibleToVerifiedOnly: boolean('visible_to_verified_only').notNull().default(false),
  showOnlineStatus: boolean('show_online_status').notNull().default(true),
  sendReadReceipts: boolean('send_read_receipts').notNull().default(true),
  notifyMatches: boolean('notify_matches').notNull().default(true),
  notifyMessages: boolean('notify_messages').notNull().default(true),
  notifySessionExpiry: boolean('notify_session_expiry').notNull().default(true),
  notifyNearby: boolean('notify_nearby').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
