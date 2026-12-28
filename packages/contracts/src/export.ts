import { z } from 'zod';
import { otpCodeSchema } from './auth.js';

/** Like deleting, this needs a fresh code: an unlocked phone is not enough. */
export const exportRequestSchema = z.object({ code: otpCodeSchema });

const time = z.iso.datetime();
/**
 * Everything kept about the person who asks, and nobody else's words. The only response that holds
 * a phone number, a birth date or a grid cell, and it goes to their owner alone.
 */
export const exportSchema = z.object({
  madeAt: time,
  account: z.object({
    phone: z.string(),
    birthDate: z.iso.date().nullable(),
    status: z.string(),
    createdAt: time,
    refusedForAgeAt: time.nullable(),
  }),
  agreements: z.array(
    z.object({
      purpose: z.string(),
      noticeVersion: z.string(),
      grantedAt: time,
      withdrawnAt: time.nullable(),
    }),
  ),
  profile: z
    .object({
      displayName: z.string(),
      gender: z.string(),
      bio: z.string().nullable(),
      occupation: z.string().nullable(),
      verified: z.boolean(),
    })
    .nullable(),
  interests: z.array(z.string()),
  preferences: z.record(z.string(), z.unknown()).nullable(),
  /** Links work for a few minutes. */
  photos: z.array(
    z.object({
      url: z.url().nullable(),
      state: z.string(),
      rejectedBecause: z.string().nullable(),
      addedAt: time,
    }),
  ),
  matches: z.array(z.object({ with: z.string().nullable(), at: time, endedAt: time.nullable() })),
  messagesSent: z.array(z.object({ to: z.string().nullable(), text: z.string(), at: time })),
  /** True when only the latest messages fit. */
  olderMessagesLeftOut: z.boolean(),
  swipes: z.object({ likes: z.number().int(), passes: z.number().int() }),
  blocked: z.array(z.object({ who: z.string().nullable(), at: time })),
  reportsMade: z.array(
    z.object({ reason: z.string(), details: z.string().nullable(), status: z.string(), at: time }),
  ),
  devices: z.array(z.object({ name: z.string().nullable(), signedInAt: time, lastUsedAt: time })),
  notifications: z.array(z.object({ type: z.string(), at: time })),
  pushDevices: z.array(z.object({ platform: z.string(), at: time })),
  deletionRequests: z.array(z.object({ at: time, cancelledAt: time.nullable() })),
  photoChecks: z.array(z.object({ status: z.string(), at: time })),
  decisionsByOurTeam: z.array(z.object({ action: z.string(), at: time })),
  /** Present only while Nearby Mode is on. No history exists. */
  nearby: z
    .object({
      cell: z.object({ lat: z.number(), lng: z.number() }),
      startedAt: time,
      expiresAt: time,
    })
    .nullable(),
});
export type Export = z.infer<typeof exportSchema>;
