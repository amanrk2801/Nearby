import { Client } from 'pg';
import { runMigrations } from '../src/database/migrate.js';
import { OWNER_URL } from './env.js';

/** Empties the test database, then migrates it from zero, exactly like a first deployment. */
export default async function setup(): Promise<void> {
  const client = new Client({ connectionString: OWNER_URL });
  await client.connect();
  await client.query(`
    DROP SCHEMA IF EXISTS drizzle CASCADE;
    DO $$ DECLARE r record; BEGIN
      FOR r IN SELECT c.oid::regclass AS name FROM pg_class c
               WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
                 AND c.relowner = 'nearby_owner'::regrole LOOP
        EXECUTE format('DROP TABLE %s CASCADE', r.name);
      END LOOP;
      FOR r IN SELECT t.oid::regtype AS name FROM pg_type t
               WHERE t.typtype = 'e' AND t.typowner = 'nearby_owner'::regrole LOOP
        EXECUTE format('DROP TYPE %s CASCADE', r.name);
      END LOOP;
      FOR r IN SELECT p.oid::regprocedure AS name FROM pg_proc p
               WHERE p.proowner = 'nearby_owner'::regrole LOOP
        EXECUTE format('DROP FUNCTION %s CASCADE', r.name);
      END LOOP;
    END $$;`);
  await client.end();
  await runMigrations(OWNER_URL);
}
