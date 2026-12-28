import { z } from 'zod';
import { userStatusSchema } from './auth.js';
import { reportReasonSchema } from './safety.js';

/** Only for the staff app. Staff sign in with their own accounts, never with a phone number. */
export const staffRoleSchema = z.enum(['moderator', 'admin']);
export type StaffRole = z.infer<typeof staffRoleSchema>;
export const staffMeSchema = z.object({ email: z.string(), role: staffRoleSchema });

const time = z.iso.datetime();
const idSchema = z.object({ id: z.uuid() });
export const adminIdSchema = idSchema;
const noteSchema = z
  .string()
  .trim()
  .min(3, 'Say why, in a few words')
  .max(500)
  .refine((text) => !text.includes('\u0000'), 'Remove the special characters');

export const reportSummarySchema = z.object({
  id: z.uuid(),
  reason: reportReasonSchema,
  status: z.enum(['open', 'in_review', 'actioned', 'dismissed']),
  urgent: z.boolean(),
  createdAt: time,
  /** Null while no response time has been confirmed. */
  dueAt: time.nullable(),
  /** Null once the account has been erased. */
  reportedName: z.string().nullable(),
  /** Reports against the same person, including this one. */
  reportsAgainst: z.number().int(),
  /** The account is hidden until somebody decides. */
  onHold: z.boolean(),
});
export type ReportSummary = z.infer<typeof reportSummarySchema>;
/** How many the queue returns at once. */
export const REPORTS_SHOWN = 100;
export const reportQueueQuerySchema = z.object({
  skip: z.coerce.number().int().min(0).max(100_000).default(0),
});
export const reportQueueSchema = z.object({
  items: z.array(reportSummarySchema),
  waiting: z.number().int(),
});

const historySchema = z.object({
  action: z.string(),
  note: z.string(),
  by: z.string().nullable(),
  at: time,
});
export const adminAccountSchema = z.object({
  id: z.uuid(),
  status: userStatusSchema,
  onHold: z.boolean(),
  displayName: z.string().nullable(),
  age: z.number().int().nullable(),
  bio: z.string().nullable(),
  verified: z.boolean(),
  joinedAt: time,
  photos: z.array(z.object({ id: z.uuid(), url: z.url(), approved: z.boolean() })),
  history: z.array(historySchema),
  /** What automatic checks noticed in the last 90 days, by kind. Never a place. */
  signals: z.array(z.object({ kind: z.string(), count: z.number().int(), lastAt: time })),
});
export type AdminAccount = z.infer<typeof adminAccountSchema>;

export const reportDetailSchema = reportSummarySchema.extend({
  details: z.string().nullable(),
  /** As it was when the report was made. */
  evidence: z.object({
    displayName: z.string(),
    gender: z.string(),
    bio: z.string().nullable(),
    occupation: z.string().nullable(),
    photos: z.array(z.url()),
    messages: z.array(
      z.object({
        seq: z.number().int(),
        fromReporter: z.boolean(),
        body: z.string(),
        sentAt: time,
      }),
    ),
    frequentReporter: z.boolean(),
  }),
  account: adminAccountSchema,
});
export type ReportDetail = z.infer<typeof reportDetailSchema>;

export const reportDecisionSchema = z.object({
  action: z.enum(['dismiss', 'warn', 'suspend', 'ban']),
  note: noteSchema,
});
export type ReportDecision = z.infer<typeof reportDecisionSchema>;
export const accountActionSchema = z.object({
  /** `release` ends a hold without a decision against the person. */
  action: z.enum(['release', 'warn', 'suspend', 'unsuspend', 'ban']),
  note: noteSchema,
});
export type AccountAction = z.infer<typeof accountActionSchema>;

export const photoQueueSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      userId: z.uuid(),
      url: z.url(),
      displayName: z.string().nullable(),
      age: z.number().int().nullable(),
      sentAt: time,
      /** Other accounts with a picture that looks the same. */
      alsoUsedBy: z.array(z.uuid()),
    }),
  ),
  waiting: z.number().int(),
});
export type PhotoQueue = z.infer<typeof photoQueueSchema>;
export const photoDecisionSchema = z.object({ decision: z.enum(['approve', 'reject']) });

/** Accounts worth a look although nobody reported them. */
export const flaggedSchema = z.object({
  items: z.array(
    z.object({
      userId: z.uuid(),
      displayName: z.string().nullable(),
      status: userStatusSchema,
      signals: z.array(z.string()),
      lastAt: time,
    }),
  ),
});
export type Flagged = z.infer<typeof flaggedSchema>;
