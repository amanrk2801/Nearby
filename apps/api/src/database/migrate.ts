import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client } from 'pg';
import { loadEnvFile } from '../config/env.js';

const MIGRATIONS = fileURLToPath(new URL('../../migrations', import.meta.url));

/** Applies pending migrations. A lock makes simultaneous deploys wait instead of colliding. */
export async function runMigrations(connectionString: string): Promise<void> {
  const client = new Client({ connectionString, application_name: 'nearby-migrate' });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext('nearby-migrations'))");
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  loadEnvFile();
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('MIGRATION_DATABASE_URL is not set');
  await runMigrations(url);
  process.stdout.write('Migrations are up to date\n');
}
