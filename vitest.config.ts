import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      // The plan asks for 95% branch coverage of the scoring engine, and sets no target elsewhere.
      include: ['packages/cricket/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/test-helpers.ts', '**/index.ts', '**/types.ts'],
      thresholds: { branches: 95 },
    },
    projects: [
      // The web app's tests run in its own project, with jsdom.
      { test: { name: 'unit', include: ['{apps,packages}/*/src/**/*.test.ts'], exclude: ['apps/web/**'] } },
      { test: { name: 'integration', include: ['tests/integration/**/*.test.ts'] } },
      './apps/web',
      { test: { name: 'contract', include: ['tests/contract/**/*.test.ts'], testTimeout: 15_000 } },
    ],
  },
});
