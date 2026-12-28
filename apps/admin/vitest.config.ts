import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.tsx'],
    // Finding things by role is slow in jsdom, and a busy machine makes it slower.
    testTimeout: 30_000,
  },
});
