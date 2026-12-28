-- Runs once, when the local database volume is first created. Production roles are created by
-- infrastructure code with real secrets; these passwords exist only on localhost.
--
--   nearby_owner  owns the schema and runs migrations
--   nearby_app    used by the API: reads and writes rows, cannot change the schema

CREATE ROLE nearby_owner LOGIN PASSWORD 'local-dev-only';
CREATE ROLE nearby_app   LOGIN PASSWORD 'local-dev-only';

CREATE DATABASE nearby      OWNER nearby_owner;
CREATE DATABASE nearby_test OWNER nearby_owner;

\connect nearby
CREATE EXTENSION IF NOT EXISTS postgis;
ALTER SCHEMA public OWNER TO nearby_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE nearby_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nearby_app;
ALTER DEFAULT PRIVILEGES FOR ROLE nearby_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO nearby_app;

\connect nearby_test
CREATE EXTENSION IF NOT EXISTS postgis;
ALTER SCHEMA public OWNER TO nearby_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE nearby_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO nearby_app;
ALTER DEFAULT PRIVILEGES FOR ROLE nearby_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO nearby_app;
