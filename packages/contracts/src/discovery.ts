import { z } from 'zod';

/**
 * Radii offered in Nearby Mode, in metres. The active_sessions CHECK constraint must list the
 * same values; an integration test compares them. There is deliberately no 100 m option: see
 * docs/architecture/discovery.md.
 */
export const NEARBY_RADII_M = [250, 500, 1000] as const;

export const nearbyRadiusSchema = z.literal(NEARBY_RADII_M);
export type NearbyRadius = z.infer<typeof nearbyRadiusSchema>;
