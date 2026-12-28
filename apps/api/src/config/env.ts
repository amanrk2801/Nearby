import { existsSync } from 'node:fs';
import { z } from 'zod';
import { CONSENT_NOTICES } from '../modules/users/consent-notice.js';
import { DRAFT_POLICIES } from './policies.js';

const LOCAL_PASSWORD = 'local-dev-only';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
    /** Number of proxies in front of the API. Wrong values let clients fake their IP address. */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    /** Signs tokens and codes. Changing it signs everyone out. */
    AUTH_SECRET: z.string().min(32),
    /** Keys the stored hash of phone numbers. Changing it breaks recognition of banned numbers. */
    PHONE_HASH_KEY: z.string().min(32),
    /** How codes are delivered. A real SMS provider is added once DLT registration is complete. */
    OTP_SENDER: z.enum(['development']),
    /** Firebase is added once its project exists. `none` sends nothing. */
    PUSH_SENDER: z.enum(['none', 'development']).default('none'),
    /** Who compares a selfie with the photos. A provider is added once one is chosen (D9). */
    SELFIE_VERIFIER: z.enum(['none', 'development']).default('none'),
    /** The company's identity provider for staff. Without these nobody can sign in as staff. */
    STAFF_OIDC_ISSUER: z.url({ protocol: /^https?$/ }).optional(),
    STAFF_OIDC_AUDIENCE: z.string().min(1).optional(),
    /** Where the provider publishes its signing keys. */
    STAFF_OIDC_JWKS_URL: z.url({ protocol: /^https?$/ }).optional(),
    OTP_MAX_PER_PHONE_PER_DAY: z.coerce.number().int().min(1).default(5),
    /** Ceiling on codes sent by the whole service, limiting the cost of SMS fraud. */
    OTP_MAX_PER_DAY: z.coerce.number().int().min(1).default(1_000),
    /** After someone gives an age under 18, how long before another birth date is accepted. */
    AGE_RETRY_DAYS: z.coerce.number().int().min(1).default(30),
    /** How long someone can change their mind after deleting their account. */
    DELETION_GRACE_DAYS: z.coerce.number().int().min(0).max(30).default(7),
    S3_REGION: z.string().min(1),
    /** Private uploads waiting to be processed. Nobody can view these, not even their owner. */
    S3_INCOMING_BUCKET: z.string().min(1),
    /** Processed photos, readable only through short-lived signed links. */
    S3_PHOTOS_BUCKET: z.string().min(1),
    /** Only for a local stand-in. Amazon S3 needs none of the four settings below. */
    S3_ENDPOINT: z.url().optional(),
    /** The same storage as phones reach it. */
    S3_PUBLIC_ENDPOINT: z.url().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    const staff = [env.STAFF_OIDC_ISSUER, env.STAFF_OIDC_AUDIENCE, env.STAFF_OIDC_JWKS_URL];
    if (staff.some(Boolean) && !staff.every(Boolean)) {
      ctx.addIssue({
        code: 'custom',
        path: ['STAFF_OIDC_ISSUER'],
        message: 'set the issuer, audience and keys address together',
      });
    }
    if (env.NODE_ENV !== 'production') return;
    ctx.addIssue({
      code: 'custom',
      path: ['OTP_SENDER'],
      message: 'the development sender cannot be used in production',
    });
    const unsafe = (key: keyof typeof env, message: string) => {
      ctx.addIssue({ code: 'custom', path: [key], message });
    };
    if (env.TRUST_PROXY_HOPS === 0) {
      unsafe('TRUST_PROXY_HOPS', 'must count the load balancer, or everyone shares one address');
    }
    if (!env.REDIS_URL.startsWith('rediss:')) unsafe('REDIS_URL', 'must use TLS (rediss://)');
    if (!/[?&]sslmode=(require|verify-ca|verify-full)\b/.test(env.DATABASE_URL)) {
      unsafe('DATABASE_URL', 'must use TLS (sslmode=verify-full)');
    }
    for (const key of ['STAFF_OIDC_ISSUER', 'STAFF_OIDC_JWKS_URL'] as const) {
      if (env[key]?.startsWith('http:')) unsafe(key, 'must use https');
    }
    if (env.SELFIE_VERIFIER === 'development') {
      ctx.addIssue({
        code: 'custom',
        path: ['SELFIE_VERIFIER'],
        message: 'the development check approves everyone and cannot be used in production',
      });
    }
    const texts = {
      'consent notice': CONSENT_NOTICES.core_service.version,
      'location consent notice': CONSENT_NOTICES.location_discovery.version,
      ...(env.SELFIE_VERIFIER !== 'none' && {
        'selfie consent notice': CONSENT_NOTICES.selfie_verification.version,
      }),
      ...DRAFT_POLICIES,
    };
    for (const [name, version] of Object.entries(texts)) {
      if (!version.endsWith('-draft')) continue;
      ctx.addIssue({
        code: 'custom',
        path: ['NODE_ENV'],
        message: `the ${name} text is a draft and needs legal review before production`,
      });
    }
    for (const key of [
      'DATABASE_URL',
      'REDIS_URL',
      'AUTH_SECRET',
      'PHONE_HASH_KEY',
      'S3_SECRET_ACCESS_KEY',
    ] as const) {
      if (env[key]?.includes(LOCAL_PASSWORD)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'uses the local development password',
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

/** Parses the environment or throws. Messages name the variable but never include its value. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Invalid environment:\n${problems}`);
}

/** Loads apps/api/.env when present. Variables that are already set win. */
export function loadEnvFile(): void {
  if (process.env.NODE_ENV !== 'production' && existsSync('.env')) process.loadEnvFile('.env');
}
