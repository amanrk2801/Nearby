import { SignJWT } from 'jose';
import type { Env } from '../../config/env.js';
import { deriveKey } from './keys.js';

export const STAFF_ISSUER = 'nearby-development-staff';

/** Stands in for the identity provider on a developer's machine. Never accepted in production. */
export function developmentStaffToken(env: Env, email: string): Promise<string> {
  if (env.NODE_ENV === 'production') throw new Error('Not available in production');
  return new SignJWT({ email, email_verified: true })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(`development:${email}`)
    .setIssuer(STAFF_ISSUER)
    .setIssuedAt()
    .setExpirationTime('12h')
    .sign(deriveKey(env.AUTH_SECRET, 'staff-token'));
}
