import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const shim = (name: string) => fileURLToPath(new URL(`./tests/shims/${name}.ts`, import.meta.url));

export default defineConfig({
  resolve: {
    // src/db runs in Node for tests: expo-sqlite is replaced by node:sqlite, and the native SMS module
    // reports "not available" as it does on web
    alias: [
      { find: /^expo-sqlite$/, replacement: shim('expo-sqlite') },
      { find: /^react-native$/, replacement: shim('react-native') },
      { find: /^expo$/, replacement: shim('expo') },
    ],
  },
  test: {
    include: ['tests/**/*.test.ts', 'src/db/**/*.test.ts'],
    environment: 'node',
    // the corpus tests regenerate and analyse ~2000 messages; allow for a loaded machine
    testTimeout: 30_000,
  },
});
