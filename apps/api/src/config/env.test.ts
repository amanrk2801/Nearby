import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://app:local-dev-only@localhost:5442/nearby',
  REDIS_URL: 'redis://:local-dev-only@localhost:6389/0',
  AUTH_SECRET: 'local-dev-only-0123456789abcdefghij',
  PHONE_HASH_KEY: 'local-dev-only-0123456789abcdefghij',
  OTP_SENDER: 'development',
  S3_REGION: 'us-east-1',
  S3_INCOMING_BUCKET: 'incoming',
  S3_PHOTOS_BUCKET: 'photos',
};

describe('parseEnv', () => {
  it('applies defaults and converts numbers', () => {
    expect(parseEnv({ ...valid, PORT: '4000' })).toMatchObject({
      PORT: 4000,
      DATABASE_POOL_MAX: 10,
    });
  });

  it('names a missing variable', () => {
    expect(() => parseEnv({ ...valid, REDIS_URL: undefined })).toThrow(/REDIS_URL/);
  });

  it('never includes a rejected value in the error', () => {
    const DATABASE_URL = 'mysql://root:hunter2@db/nearby';
    expect(() => parseEnv({ ...valid, DATABASE_URL })).toThrow(/DATABASE_URL/);
    expect(() => parseEnv({ ...valid, DATABASE_URL })).not.toThrow(/hunter2/);
  });

  it('refuses local passwords in production', () => {
    expect(() => parseEnv({ ...valid, NODE_ENV: 'production' })).toThrow(/local development/);
  });

  it.each([
    ['TRUST_PROXY_HOPS', {}],
    ['REDIS_URL', {}],
    ['DATABASE_URL', {}],
    ['STAFF_OIDC_JWKS_URL', { STAFF_OIDC_JWKS_URL: 'http://id.example.com/keys' }],
  ])('refuses an unsafe %s in production', (name, extra) => {
    expect(() => parseEnv({ ...valid, ...extra, NODE_ENV: 'production' })).toThrow(
      new RegExp(`${name}: must`),
    );
  });

  it('refuses to log sign-in codes in production', () => {
    expect(() => parseEnv({ ...valid, NODE_ENV: 'production' })).toThrow(/OTP_SENDER/);
  });

  it('refuses a draft consent notice in production', () => {
    expect(() => parseEnv({ ...valid, NODE_ENV: 'production' })).toThrow(/consent notice/);
  });

  it('refuses draft policies in production', () => {
    expect(() => parseEnv({ ...valid, NODE_ENV: 'production' })).toThrow(/account deletion/);
  });
});
