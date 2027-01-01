// Unit tests for the app's pure data logic (ledger maths, keys, backup crypto).
// Run: npx vitest run --config src/db/vitest.config.mts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/db/**/*.test.ts'],
    environment: 'node',
    root: new URL('../..', import.meta.url).pathname,
  },
});
