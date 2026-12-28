import { z } from 'zod';

export const blockRequestSchema = z.object({ userId: z.uuid() });
export const blocksSchema = z.object({
  items: z.array(
    z.object({
      userId: z.uuid(),
      displayName: z.string(),
      blockedAt: z.iso.datetime(),
    }),
  ),
});
export type BlockedPerson = z.infer<typeof blocksSchema>['items'][number];

export const reportReasonSchema = z.enum([
  'intimate_imagery',
  'underage',
  'threat_or_violence',
  'harassment',
  'impersonation',
  'spam_or_scam',
  'offline_behaviour',
  'other',
]);
export type ReportReason = z.infer<typeof reportReasonSchema>;

export const REPORT_DETAILS_MAX = 1000;
export const reportRequestSchema = z.object({
  userId: z.uuid(),
  reason: reportReasonSchema,
  details: z
    .string()
    .trim()
    .max(REPORT_DETAILS_MAX, `Use at most ${REPORT_DETAILS_MAX} characters`)
    // PostgreSQL cannot store NUL.
    .refine((text) => !text.includes('\u0000'), 'Remove the special characters')
    .optional(),
  /** Also block the person, in the same step. */
  block: z.boolean(),
});
export type ReportRequest = z.infer<typeof reportRequestSchema>;
