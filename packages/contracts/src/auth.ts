import { z } from 'zod';

/** Indian mobile numbers in E.164 form. Other countries are not accepted: see docs/architecture/auth.md. */
export const phoneSchema = z.string().regex(/^\+91[6-9]\d{9}$/, 'Enter a 10-digit mobile number');

export const OTP_LENGTH = 6;
export const otpCodeSchema = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');

export const userStatusSchema = z.enum(['onboarding', 'active', 'suspended', 'banned', 'deleted']);
export type UserStatus = z.infer<typeof userStatusSchema>;

export const otpRequestSchema = z.object({ phone: phoneSchema });
/** The same whether or not the number has an account. */
export const otpRequestedSchema = z.object({
  resendAfterSeconds: z.number().int(),
  expiresInSeconds: z.number().int(),
});

/** The challenge ID goes back with the code. Without it, nobody can use or spoil that code. */
export const signInCodeSchema = otpRequestedSchema.extend({ challengeId: z.uuid() });

export const otpVerifySchema = z.object({
  challengeId: z.uuid(),
  phone: phoneSchema,
  code: otpCodeSchema,
  /** Shown to the user in their list of signed-in devices. */
  deviceLabel: z.string().trim().min(1).max(60).optional(),
});

export const refreshSchema = z.object({ refreshToken: z.string().max(200) });

export const tokensSchema = z.object({ accessToken: z.string(), refreshToken: z.string() });
export type Tokens = z.infer<typeof tokensSchema>;

export const authSessionSchema = z.object({
  id: z.uuid(),
  deviceLabel: z.string().nullable(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime(),
  current: z.boolean(),
});
export const authSessionsSchema = z.object({ items: z.array(authSessionSchema) });
export type AuthSession = z.infer<typeof authSessionSchema>;
