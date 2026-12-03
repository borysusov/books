import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const E2E_SESSION_SECRET = 'e2e-only-secret-e2e-only-secret-e2e-only';
export const E2E_OWNER = 'owner@example.com';
export const E2E_CONTACT = 'contact@example.com';
/** On a Mac, off CI, e2e's Chromium draws on the real GPU, as the owner's browser does (#271). */
export const E2E_GPU = process.platform === 'darwin' && !process.env.CI;

const port = Number(process.env.E2E_PORT ?? 3100); // override to run worktrees side by side
// a fresh copy of the committed placeholder store per run, as Edit mode tests write its Draft and Publish
const store = join(tmpdir(), `books-e2e-store-${port}`);

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  // tests of one file spread over the workers, so the long files are not one worker's queue; edit.e2e.ts opts out
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // `@screenshots`: tests that only save screenshots for a PR's before/after (AGENTS.md); they run locally, not on CI
  grepInvert: process.env.CI ? /@screenshots/ : undefined,
  // `@publish`: Edit mode tests that change the published document, which every other test reads. They run last,
  // once every other test is done, so no worker sees a Publish half-way (#232). `--no-deps` runs them alone.
  projects: [
    { name: 'site', grepInvert: process.env.CI ? [/@screenshots/, /@publish/] : /@publish/ },
    { name: 'publish', grep: /@publish/, dependencies: ['site'] },
  ],
  // CI also writes JSON, for the slow-test report in .github/workflows/ci.yml
  reporter: process.env.CI ? [['github'], ['list'], ['json', { outputFile: 'playwright-report/results.json' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    // on a Mac, a real GPU, as the owner's browser has, so the tight `frameBudget` bounds hold (#271); headless
    // Chromium renders WebGL in software otherwise, as on CI, where they scale
    ...(E2E_GPU && { launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] } }),
  },
  webServer: {
    // a fresh copy of the placeholder Books (`pnpm --filter @books/books placeholders` regenerates them), then a
    // production build with the pseudo-language switched on
    command: `rm -rf ${store} && cp -R ../../features/books/placeholder-store ${store} && next build && next start -p ${port}`,
    // a throwaway session secret and a placeholder Allow-list, so e2e can seal its own session; no Google client;
    // a placeholder contact address (the End card without one is checked by hand: it is baked into the static build);
    // always the placeholder store, even when .env.local points BOOKS_STORE at the Owner's private Books
    env: {
      NEXT_PUBLIC_PSEUDO_LOCALE: '1',
      SESSION_SECRET: E2E_SESSION_SECRET,
      OWNER_EMAILS: E2E_OWNER,
      CONTACT_EMAIL: E2E_CONTACT,
      BOOKS_STORE: store,
    },
    url: `http://localhost:${port}/en`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000, // a production build, on a loaded machine
  },
});
