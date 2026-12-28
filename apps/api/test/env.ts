import { parseEnv } from '../src/config/env.js';

const PG = process.env.TEST_PG_HOST ?? '127.0.0.1:5442';
const REDIS = process.env.TEST_REDIS_HOST ?? '127.0.0.1:6389';
const S3 = process.env.TEST_S3_HOST ?? '127.0.0.1:7070';

/** Test files run at the same time, each worker with a database and Redis number of its own. */
export const TEST_WORKERS = 4;
const worker = Number(process.env.VITEST_POOL_ID ?? 1);
// The name is fixed so that tests can never reset a development database.
export const testDatabase = (n: number) => `nearby_test_${n}`;
export const ownerUrl = (n: number) =>
  `postgresql://nearby_owner:local-dev-only@${PG}/${testDatabase(n)}`;
/** Only for creating the test databases. */
export const SUPERUSER_URL = `postgresql://postgres:local-dev-only@${PG}/postgres`;
export const OWNER_URL = ownerUrl(worker);
export const APP_URL = `postgresql://nearby_app:local-dev-only@${PG}/${testDatabase(worker)}`;

export const testEnv = parseEnv({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  AUTH_SECRET: 'test-auth-secret-0123456789abcdefghijkl',
  PHONE_HASH_KEY: 'test-phone-key-0123456789abcdefghijklmn',
  OTP_SENDER: 'development',
  S3_REGION: 'us-east-1',
  S3_INCOMING_BUCKET: 'nearby-test-incoming',
  S3_PHOTOS_BUCKET: 'nearby-test-photos',
  S3_ENDPOINT: `http://${S3}`,
  S3_ACCESS_KEY_ID: 'nearby',
  S3_SECRET_ACCESS_KEY: 'local-dev-only',
  DATABASE_URL: APP_URL,
  REDIS_URL: `redis://:local-dev-only@${REDIS}/${worker}`,
});
