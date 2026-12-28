import { sql } from 'drizzle-orm';
import { boolean, pgEnum, pgTable, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';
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
});

/** Files still to be erased. Filled by a trigger when a photo row is deleted. */
export const photoErasures = pgTable('photo_erasures', {
  storageKey: text('storage_key').primaryKey(),
  /** Set when the original upload must be erased too. */
  photoId: uuid('photo_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
