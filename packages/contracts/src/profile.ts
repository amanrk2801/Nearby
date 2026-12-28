import { z } from 'zod';

export const genderSchema = z.enum(['woman', 'man', 'nonbinary']);
export type Gender = z.infer<typeof genderSchema>;

export const NAME_MAX = 30;
export const BIO_MAX = 300;
export const OCCUPATION_MAX = 60;

// Letters of any script with their vowel signs, so Marathi and Hindi names work. No digits or
// symbols, which keeps phone numbers and links out of names.
const NAME = /^(?:\p{L}|\p{M}|\u200c|\u200d)(?:\p{L}|\p{M}|\u200c|\u200d|[ .'’-])+$/u;
// Control characters other than a line break. PostgreSQL cannot store NUL at all.
const CONTROL = /[^\P{Cc}\n]/u;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .refine((text) => !CONTROL.test(text), 'Remove the special characters')
    .transform((text) => (text === '' ? null : text))
    .nullable();

export const profileInputSchema = z.object({
  displayName: z
    .string()
    .trim()
    .max(NAME_MAX, `Use at most ${NAME_MAX} characters`)
    .refine((name) => NAME.test(name), 'Use at least 2 letters, without numbers or symbols'),
  gender: genderSchema,
  bio: optionalText(BIO_MAX),
  occupation: optionalText(OCCUPATION_MAX),
  showOccupation: z.boolean(),
});
export type ProfileInput = z.infer<typeof profileInputSchema>;

/** The signed-in user's own profile. */
export const myProfileSchema = z.object({
  displayName: z.string(),
  gender: genderSchema,
  bio: z.string().nullable(),
  occupation: z.string().nullable(),
  showOccupation: z.boolean(),
  /** Others see the age, never the birth date. */
  age: z.number().int(),
});
export type MyProfile = z.infer<typeof myProfileSchema>;
