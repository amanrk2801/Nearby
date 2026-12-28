import { describe, expect, it } from 'vitest';
import { ageOn, birthDateSchema, todayInIndia } from './account.js';
import { profileInputSchema } from './profile.js';

describe('age', () => {
  it.each([
    ['2008-12-28', '2026-12-28', 18],
    ['2008-12-29', '2026-12-28', 17],
    ['2008-02-29', '2026-02-28', 17],
    ['2008-02-29', '2026-03-01', 18],
  ])('born %s, on %s: %i', (born, today, age) => {
    expect(ageOn(born, today)).toBe(age);
  });

  it('uses the date in India', () => {
    expect(todayInIndia(new Date('2026-12-27T18:29:59Z'))).toBe('2026-12-27');
    expect(todayInIndia(new Date('2026-12-27T18:30:00Z'))).toBe('2026-12-28');
  });

  it.each(['2001-02-29', '1850-01-01', '2999-01-01', '01/02/2000', ''])('rejects %s', (date) => {
    expect(birthDateSchema.safeParse(date).success).toBe(false);
  });
});

describe('profile', () => {
  const input = {
    displayName: 'Asha',
    gender: 'woman',
    bio: null,
    occupation: null,
    showOccupation: true,
  };
  const withName = (displayName: string) =>
    profileInputSchema.safeParse({ ...input, displayName }).success;

  it.each(['Asha', 'आशा', 'श्रीनिवास', 'Mary-Jane O’Neil', 'A. R. Rao'])('accepts %s', (name) => {
    expect(withName(name)).toBe(true);
  });
  it.each(['A', ' A ', 'Call 98765', 'asha@home', 'www/me', '...', 'x'.repeat(31)])(
    'rejects %s',
    (name) => {
      expect(withName(name)).toBe(false);
    },
  );

  it('stores blank text as nothing and refuses control characters', () => {
    expect(profileInputSchema.parse({ ...input, bio: '  ' }).bio).toBeNull();
    expect(profileInputSchema.parse({ ...input, bio: 'a\nb' }).bio).toBe('a\nb');
    expect(profileInputSchema.safeParse({ ...input, bio: 'a\u0000b' }).success).toBe(false);
  });
});
