import { z } from 'zod';
import { otpCodeSchema, userStatusSchema } from './auth.js';

export const MIN_AGE = 18;
export const MAX_AGE = 100;

/** Completed years on a given day. Both dates are YYYY-MM-DD. */
export function ageOn(birthDate: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

/** The calendar date in India, whatever the clock's own time zone. */
export function todayInIndia(now = new Date()): string {
  // India has one time zone and no daylight saving.
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

/** A real, plausible date. Being old enough is a separate check with its own answer. */
export const birthDateSchema = z.iso.date('Enter a real date').refine((date) => {
  const age = ageOn(date, todayInIndia());
  return age >= 0 && age <= MAX_AGE;
}, 'Check the year');
export const birthDateRequestSchema = z.object({ birthDate: birthDateSchema });

/** What is left before the account is complete, in the order to do it. */
export const onboardingStepSchema = z.enum([
  'consent',
  'birth_date',
  'profile',
  'photos',
  'interests',
  'preferences',
]);
export type OnboardingStep = z.infer<typeof onboardingStepSchema>;

/** The signed-in user's own account. */
export const meSchema = z.object({
  id: z.uuid(),
  status: userStatusSchema,
  /** Empty while the account is still `onboarding` means our team has to check the photos. */
  onboarding: z.array(onboardingStepSchema),
  /** When the account will be erased, if the user asked for that. It can be cancelled until then. */
  deletionAt: z.iso.datetime().nullable(),
});
export type Me = z.infer<typeof meSchema>;

/** Things a person can agree to separately. */
export const consentPurposeSchema = z.enum([
  'core_service',
  'location_discovery',
  'selfie_verification',
]);
export type ConsentPurpose = z.infer<typeof consentPurposeSchema>;

export const consentNoticeSchema = z.object({
  version: z.string(),
  purpose: consentPurposeSchema,
  title: z.string(),
  intro: z.string(),
  items: z.array(z.object({ data: z.string(), reason: z.string() })),
  withdrawal: z.string(),
});
export type ConsentNotice = z.infer<typeof consentNoticeSchema>;

export const consentNoticeQuerySchema = z.object({
  purpose: consentPurposeSchema.default('core_service'),
});

export const consentRequestSchema = z.object({
  purpose: consentPurposeSchema,
  /** The version that was on screen. */
  noticeVersion: z.string().max(60),
});
export const consentsSchema = z.object({
  items: z.array(
    z.object({
      purpose: consentPurposeSchema,
      noticeVersion: z.string(),
      grantedAt: z.iso.datetime(),
    }),
  ),
});

/** Deleting an account needs a fresh code, so that an unlocked phone is not enough. */
export const deletionRequestSchema = z.object({ code: otpCodeSchema });
export const deletionSchema = z.object({ deletionAt: z.iso.datetime() });
