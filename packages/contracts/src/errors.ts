import { z } from 'zod';

/** Every error code the API can send. The app decides what to do from the code, not the message. */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'MALFORMED_REQUEST',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'PAYLOAD_TOO_LARGE',
  'RATE_LIMITED',
  'OTP_INCORRECT',
  'OTP_EXPIRED',
  'ACCOUNT_BANNED',
  'CONSENT_REQUIRED',
  'UNDERAGE',
  'INVALID_CELL',
  'LOCATION_REJECTED',
  'NEARBY_INACTIVE',
  'WAITING_FOR_REPLY',
  'UNAVAILABLE',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const errorResponseSchema = z.object({
  error: z.object({
    // A plain string, so an installed app still understands errors after the API adds a code.
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    /** Seconds to wait, when trying again later will help. */
    retryAfterSeconds: z.number().int().optional(),
    fields: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
export type FieldProblem = NonNullable<ErrorResponse['error']['fields']>[number];
