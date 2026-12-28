import { z } from 'zod';

export const verificationSchema = z.object({
  /** False until a provider is set up. The app then does not offer it. */
  available: z.boolean(),
  state: z.enum(['none', 'pending', 'verified', 'rejected']),
});
export type Verification = z.infer<typeof verificationSchema>;

/** Where to take the selfie, on the provider's page. Null when there is nothing to open. */
export const verificationStartSchema = z.object({ url: z.url().nullable() });
