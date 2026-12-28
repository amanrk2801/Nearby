import { parseEnv } from '../src/config/env.js';

const PG = process.env.TEST_PG_HOST ?? '127.0.0.1:5442';
const REDIS = process.env.TEST_REDIS_HOST ?? '127.0.0.1:6389';

// The database name is fixed so that tests can never reset a development database.
export const OWNER_URL = `postgresql://nearby_owner:local-dev-only@${PG}/nearby_test`;
export const APP_URL = `postgresql://nearby_app:local-dev-only@${PG}/nearby_test`;

export const testEnv = parseEnv({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: APP_URL,
  REDIS_URL: `redis://:local-dev-only@${REDIS}/1`,
});
