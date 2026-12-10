import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Integration tests write artifacts into per-test temp dirs; keep runs isolated.
    pool: 'forks',
    testTimeout: 60_000,
  },
});
