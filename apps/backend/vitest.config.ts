import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    projects: [
      {
        // Fast, no services: `pnpm backend test`
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.spec.ts'],
          exclude: [...configDefaults.exclude, 'src/**/*.integration.spec.ts'],
        },
      },
      {
        // The whole app over HTTP: `pnpm backend test:integration`
        extends: true,
        test: {
          name: 'integration',
          sequence: { groupOrder: 1 },
          include: ['src/**/*.integration.spec.ts'],
          testTimeout: 30_000,
          hookTimeout: 90_000,
          maxWorkers: 4,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Declarations without behaviour of their own
      exclude: ['src/**/*.spec.ts', 'src/**/*.module.ts'],
      reporter: ['text', 'html', 'json-summary', 'lcov'],
      reportsDirectory: 'coverage',
      // A little under what the suite reaches (docs/testing)
      thresholds: { statements: 96, branches: 86, functions: 96, lines: 97 },
    },
  },
});
