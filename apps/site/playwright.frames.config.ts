import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * `pnpm frames`: the e2e production build with placeholder Books, then `e2e/frames.ts` plays each motion the owner
 * tests and saves a strip of its frames to `screenshots/frames/`. A failed run's trace is kept in
 * `screenshots/frames-failed/`. Something to look at, not a test.
 */
export default defineConfig(base, {
  testMatch: 'frames.ts',
  // a failed run's trace and error context, copied to `screenshots/frames-failed/<time>/`, out of `test-results/`,
  // which the next run empties (#314)
  reporter: [['list'], ['./scripts/keep-failure.mjs']],
  workers: 1,
  timeout: 120_000,
  // a real GPU, as the owner's browser has: e2e's own setting on a Mac (playwright.config.ts)
});
