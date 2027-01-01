import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts', 'src/db/**/*.test.ts'],
    environment: 'node',
    // the corpus tests regenerate and analyse ~2000 messages; allow for a loaded machine
    testTimeout: 30_000,
  },
});
