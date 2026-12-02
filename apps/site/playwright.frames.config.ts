import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * `pnpm frames`: the e2e production build with placeholder Books, then `e2e/frames.ts` plays each motion the owner
 * tests and saves a strip of its frames to `screenshots/frames/`. Something to look at, not a test.
 */
export default defineConfig(base, {
  testMatch: 'frames.ts',
  reporter: 'list',
  workers: 1,
  timeout: 120_000,
  // a real GPU, as the owner's browser has; e2e's default headless Chromium renders WebGL in software
  use: { launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] } },
});
