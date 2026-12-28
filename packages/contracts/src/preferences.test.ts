import { describe, expect, it } from 'vitest';
import { interestsInputSchema, preferencesSchema } from './preferences.js';

const PREFERENCES = {
  intents: ['friendship'],
  interestedIn: ['woman', 'man'],
  ageMin: 21,
  ageMax: 30,
};
const accepts = (change: object) =>
  preferencesSchema.safeParse({ ...PREFERENCES, ...change }).success;

describe('preferences', () => {
  it('accepts a single age', () => {
    expect(accepts({ ageMin: 25, ageMax: 25 })).toBe(true);
  });
  it.each([
    { ageMin: 17 },
    { ageMin: 31 },
    { ageMax: 101 },
    { intents: [] },
    { intents: ['dating', 'dating'] },
    { interestedIn: [] },
  ])('rejects %j', (change) => {
    expect(accepts(change)).toBe(false);
  });
});

it.each([
  [[1, 2, 3], true],
  [[1, 2], false],
  [[1, 2, 2], false],
  [Array.from({ length: 11 }, (_, i) => i + 1), false],
])('interests %j: %s', (ids, ok) => {
  expect(interestsInputSchema.safeParse({ ids }).success).toBe(ok);
});
