import { createHmac } from 'node:crypto';

type Purpose = 'access-token' | 'refresh-token' | 'otp' | 'cell-budget' | 'staff-token' | 'spam';

/** Separate key per purpose from one secret, so a value made for one use is useless in another. */
export function deriveKey(secret: string, purpose: Purpose): Buffer {
  return createHmac('sha256', secret).update(`nearby/${purpose}/v1`).digest();
}
