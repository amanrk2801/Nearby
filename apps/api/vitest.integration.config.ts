import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.integration.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 15_000,
    // Files share one database, so they run one after another.
    fileParallelism: false,
  },
});
