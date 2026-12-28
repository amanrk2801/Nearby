import { z } from 'zod';
import { MAX_AGE, MIN_AGE } from './account.js';
import { genderSchema } from './profile.js';

/** What someone is open to. People see each other only when they share at least one. */
export const intentSchema = z.enum(['dating', 'friendship', 'conversation']);
export type Intent = z.infer<typeof intentSchema>;

const distinct = (items: unknown[]) => new Set(items).size === items.length;
export const intentsSchema = z
  .array(intentSchema)
  .min(1, 'Choose at least one')
  .max(intentSchema.options.length)
  .refine(distinct, 'Choose each only once');

const ageSchema = z
  .number('Enter an age')
  .int()
  .min(MIN_AGE, `The youngest age is ${MIN_AGE}`)
  .max(MAX_AGE, `The oldest age is ${MAX_AGE}`);

/** Who someone wants to meet. Applied in both directions: see docs/architecture/discovery.md. */
export const preferencesSchema = z
  .object({
    intents: intentsSchema,
    interestedIn: z
      .array(genderSchema)
      .min(1, 'Choose at least one')
      .max(genderSchema.options.length)
      .refine(distinct, 'Choose each only once'),
    ageMin: ageSchema,
    ageMax: ageSchema,
  })
  .refine((value) => value.ageMin <= value.ageMax, {
    path: ['ageMax'],
    error: 'This must not be lower than the youngest age',
  });
export type Preferences = z.infer<typeof preferencesSchema>;

export const INTERESTS_MIN = 3;
export const INTERESTS_MAX = 10;

export const interestSchema = z.object({ id: z.number().int(), label: z.string() });
export type Interest = z.infer<typeof interestSchema>;
export const interestsSchema = z.object({ items: z.array(interestSchema) });
export const interestsInputSchema = z.object({
  ids: z
    .array(z.number().int().min(1).max(32_767))
    .min(INTERESTS_MIN, `Choose at least ${INTERESTS_MIN}`)
    .max(INTERESTS_MAX, `Choose at most ${INTERESTS_MAX}`)
    .refine(distinct, 'Choose each only once'),
});
