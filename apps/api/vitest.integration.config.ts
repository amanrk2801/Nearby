import { defineConfig } from 'vitest/config';
import { TEST_WORKERS } from './test/env.js';

export default defineConfig({
  test: {
    include: ['test/**/*.integration.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 15_000,
    maxWorkers: TEST_WORKERS,
  },
});
