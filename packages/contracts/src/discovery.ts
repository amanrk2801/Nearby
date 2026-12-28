import { z } from 'zod';
import { intentSchema, intentsSchema } from './preferences.js';

/**
 * Radii offered in Nearby Mode, in metres. The active_sessions CHECK constraint must list the
 * same values; an integration test compares them. There is deliberately no 100 m option: see
 * docs/architecture/discovery.md.
 */
export const NEARBY_RADII_M = [250, 500, 1000] as const;

export const nearbyRadiusSchema = z.literal(NEARBY_RADII_M);
export type NearbyRadius = z.infer<typeof nearbyRadiusSchema>;

export const NEARBY_MINUTES = [60, 120, 240] as const;
export type NearbyMinutes = (typeof NEARBY_MINUTES)[number];
/** The app looks again at most this often while Nearby is on, and the API accepts no more. */
export const CELL_REFRESH_SECONDS = 300;

/** The centre of a grid cell from `snapToCell`, never the phone's position. The API checks it. */
const cellSchema = z.object({ lat: z.number(), lng: z.number() });
const whereSchema = z.object({
  cell: cellSchema,
  /** Android says when another app supplies the position. */
  mocked: z.boolean().optional(),
});

export const nearbyStartSchema = whereSchema.extend({
  radiusM: nearbyRadiusSchema,
  intents: intentsSchema,
  durationMinutes: z.literal(NEARBY_MINUTES),
});
export type NearbyStart = z.infer<typeof nearbyStartSchema>;
export const nearbyMoveSchema = whereSchema;
export type NearbyMove = z.infer<typeof nearbyMoveSchema>;

/** Never repeats the cell. */
export const nearbySessionSchema = z.object({
  radiusM: nearbyRadiusSchema,
  intents: z.array(intentSchema),
  startedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
export type NearbySession = z.infer<typeof nearbySessionSchema>;
export const nearbyStatusSchema = z.object({ session: nearbySessionSchema.nullable() });

/** The only thing anyone is told about how far away someone is. */
export const distanceBandSchema = z.enum(['very_close', 'walking_distance', 'wider_area']);
export type DistanceBand = z.infer<typeof distanceBandSchema>;

/** What one person may see of another. */
export const personSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  age: z.number().int(),
  bio: z.string().nullable(),
  /** Null when there is none or it is hidden. */
  occupation: z.string().nullable(),
  verified: z.boolean(),
  photos: z.array(z.object({ id: z.uuid(), url: z.url() })),
  sharedInterests: z.array(z.string()),
});
export type Person = z.infer<typeof personSchema>;

export const cardSchema = personSchema.extend({
  sharedIntents: z.array(intentSchema),
  distance: distanceBandSchema,
});
export type Card = z.infer<typeof cardSchema>;

export const DECK_SIZE = 20;
export const deckRequestSchema = z.object({
  /** Cards the phone already has. */
  exclude: z.array(z.uuid()).max(100).default([]),
});
export const deckSchema = z.object({ items: z.array(cardSchema) });
