import { Client } from 'pg';
import { runMigrations } from '../src/database/migrate.js';
import { ownerUrl, SUPERUSER_URL, TEST_WORKERS, testDatabase } from './env.js';

/** Recreates one database per test worker, and migrates each from zero like a first deployment. */
export default async function setup(): Promise<void> {
  const admin = new Client({ connectionString: SUPERUSER_URL });
  await admin.connect();
  const workers = Array.from({ length: TEST_WORKERS }, (_, i) => i + 1);
  for (const worker of workers) {
    const name = testDatabase(worker);
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name} OWNER nearby_owner`);
  }
  await admin.end();
  await Promise.all(workers.map(prepare));
}

/** The same preparation as infrastructure/docker/postgres/20-nearby.sql. */
async function prepare(worker: number): Promise<void> {
  const url = new URL(SUPERUSER_URL);
  url.pathname = testDatabase(worker);
  const client = new Client({ connectionString: url.href });
  await client.connect();
  await client.query(`
    CREATE EXTENSION IF NOT EXISTS postgis;
    ALTER SCHEMA public OWNER TO nearby_owner;
    ALTER DEFAULT PRIVILEGES FOR ROLE nearby_owner IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nearby_app;
    ALTER DEFAULT PRIVILEGES FOR ROLE nearby_owner IN SCHEMA public
      GRANT USAGE, SELECT ON SEQUENCES TO nearby_app;`);
  await client.end();
  await runMigrations(ownerUrl(worker));
}
