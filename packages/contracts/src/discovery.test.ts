import { describe, expect, it } from 'vitest';
import { nearbyRadiusSchema } from './discovery.js';

describe('nearbyRadiusSchema', () => {
  it.each([250, 500, 1000])('accepts %i m', (radius) => {
    expect(nearbyRadiusSchema.safeParse(radius).success).toBe(true);
  });

  it.each([100, 0, 251, '250', null])('rejects %s', (radius) => {
    expect(nearbyRadiusSchema.safeParse(radius).success).toBe(false);
  });
});
