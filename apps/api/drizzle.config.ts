import { defineConfig } from 'drizzle-kit';

// Used only by `pnpm db:new --name <name>`, which creates an empty SQL migration to write by hand.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema/index.ts',
  out: './migrations',
});
