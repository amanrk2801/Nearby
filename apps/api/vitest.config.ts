import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Image tests take a second alone, and far longer on a CI machine that also lints and builds.
  test: { include: ['src/**/*.test.ts'], testTimeout: 30_000 },
});
