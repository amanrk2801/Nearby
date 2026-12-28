import { Inject, Injectable, Logger } from '@nestjs/common';
import type { StaffRole } from '@nearby/contracts';
import { sql } from 'drizzle-orm';
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from 'jose';
import { z } from 'zod';
import { AppError } from '../../common/http/app-error.js';
import { ENV } from '../../config/config.module.js';
import type { Env } from '../../config/env.js';
import { DB, type Database } from '../../database/database.module.js';
import { deriveKey } from './keys.js';
import { STAFF_ISSUER } from './staff-token.js';

export interface Staff {
  id: string;
  email: string;
  role: StaffRole;
}

const claimsSchema = z.object({
  sub: z.string().min(1),
  email: z.string().min(3),
  // Without this, anyone could claim a colleague's address at some providers.
  email_verified: z.literal(true),
});

/**
 * Recognises staff by the ID token of the company's identity provider, which is also where two-step
 * sign-in is enforced. A valid token is not enough: the person must be in staff_users.
 */
@Injectable()
export class StaffAuthService {
  private readonly logger = new Logger(StaffAuthService.name);
  private readonly keys: ReturnType<typeof createRemoteJWKSet> | null;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(DB) private readonly db: Database,
  ) {
    this.keys = env.STAFF_OIDC_JWKS_URL
      ? createRemoteJWKSet(new URL(env.STAFF_OIDC_JWKS_URL), { timeoutDuration: 5_000 })
      : null;
  }

  async authenticate(token: string): Promise<Staff | null> {
    const claims = claimsSchema.safeParse(await this.verify(token));
    if (!claims.success) return null;
    const { sub, email } = claims.data;
    // The first sign-in ties the row to this person. Later ones must be the same person.
    const { rows } = await this.db.execute<{ id: string; email: string; role: StaffRole }>(sql`
      SELECT id, email, role FROM staff_users
      WHERE email = lower(${email}) AND is_active
        AND (oidc_subject IS NULL OR oidc_subject = ${sub})`);
    const [staff] = rows;
    if (!staff) return null;
    await this.db.execute(sql`
      UPDATE staff_users SET oidc_subject = ${sub} WHERE id = ${staff.id} AND oidc_subject IS NULL`);
    return staff;
  }

  private async verify(token: string): Promise<JWTPayload | null> {
    const { STAFF_OIDC_ISSUER: issuer, STAFF_OIDC_AUDIENCE: audience } = this.env;
    try {
      if (this.keys && issuer && audience) {
        const { payload } = await jwtVerify(token, this.keys, {
          issuer,
          audience,
          algorithms: ['RS256', 'ES256', 'EdDSA'],
          requiredClaims: ['exp'],
        });
        return payload;
      }
      if (this.env.NODE_ENV === 'production') return null;
      const { payload } = await jwtVerify(token, deriveKey(this.env.AUTH_SECRET, 'staff-token'), {
        issuer: STAFF_ISSUER,
        algorithms: ['HS256'],
        requiredClaims: ['exp'],
      });
      return payload;
    } catch (error) {
      // A wrong or expired token is ordinary. Not reaching the provider is not.
      const unreachable =
        error instanceof errors.JWKSTimeout ||
        !(error instanceof errors.JOSEError) ||
        error.code === 'ERR_JOSE_GENERIC';
      if (!unreachable) return null;
      this.logger.error({ err: error }, 'The staff identity provider cannot be reached');
      throw new AppError('UNAVAILABLE', 'Staff sign-in is not available right now');
    }
  }
}
