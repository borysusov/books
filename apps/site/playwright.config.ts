import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error: a plain .mjs script, shared with `pnpm frames:check`
import { booksStore } from './scripts/books-store.mjs';
// @ts-expect-error: a plain .mjs script, shared with `pnpm e2e:stop`
import { assertPortIsOurs, worktreePort } from './scripts/e2e-port.mjs';

export const E2E_SESSION_SECRET = 'e2e-only-secret-e2e-only-secret-e2e-only';
export const E2E_OWNER = 'owner@example.com';
export const E2E_CONTACT = 'contact@example.com';
/** On a Mac, off CI, e2e's Chromium draws on the real GPU, as the owner's browser does (#271). */
export const E2E_GPU = process.platform === 'darwin' && !process.env.CI;

// `pnpm e2e:real` (#273): the real Books (BOOKS_STORE) under the placeholder Books' slugs and text
// (`scripts/real-store.mjs`), so every spec runs on their images and shapes. Its own port, so neither run reuses the
// other's server; no `@screenshots` tests, and test output (traces, failure screenshots) outside the repo.
const real = process.env.E2E_REAL ? (booksStore() as string) : undefined;
// `pnpm e2e:release` (#365): the specs on the release build (`pnpm release`), plain files served by Workers static assets'
// rules (`scripts/static-serve.mjs`), so without Edit mode and sign-in, whose tests (`@edit`) are left out. With E2E_REAL
// too, on the real Books. Never a reused server: one on the port is a server build.
const release = !!process.env.E2E_RELEASE;
// E2E_PORT, else 3100 (3200 for e2e:real) in the main checkout and a port from its path in a linked worktree (#310)
const port = worktreePort(!!real) as number;
// off CI, a server already on the port is reused: never another checkout's, which a hash collision can put there (#323)
if (!process.env.CI) assertPortIsOurs(port);
// a fresh copy of the committed placeholder store per run, as Edit mode tests write its Draft and Publish
const store = join(tmpdir(), `books-e2e-store-${port}`);
// the store the server reads, for tests that read a Book's stored tone or size (on `pnpm e2e:real`, the real Books')
process.env.E2E_STORE = store;
const placeholders = '../../features/books/placeholder-store';
const skipped = [
  ...(process.env.CI || real || process.env.E2E_EDIT ? [/@screenshots/] : []),
  ...(release ? [/@edit/] : []),
];

const copyStore = real
  ? `node scripts/real-store.mjs '${real}' ${placeholders} ${store}`
  : `rm -rf ${store} && cp -R ${placeholders} ${store}`;
const buildAndServe = release
  ? `node scripts/release.mjs --build-only && node scripts/static-serve.mjs out ${port}`
  : `next build && next start -p ${port}`;

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  // tests of one file spread over the workers, so the long files are not one worker's queue; edit.e2e.ts opts out
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  ...(real && { outputDir: join(tmpdir(), 'books-e2e-real-results') }),
  // `@screenshots`: tests that only save screenshots for a PR's before/after (AGENTS.md); they run locally, not on CI.
  // Every test's group, by which the scripts in package.json pick (`--grep`), is explained in e2e/test.ts (#488).
  grepInvert: skipped,
  // `@publish`: Edit mode tests that change the published document, which every other test reads. They run last,
  // once every other test is done, so no worker sees a Publish half-way (#232). `--no-deps` runs them alone.
  // `e2e:edit` (#488): only the tests of Edit mode and sign-in, without their screenshots. Not by `--grep`,
  // which a dependency ignores.
  projects: [
    { name: 'site', grepInvert: [...skipped, /@publish/], ...(process.env.E2E_EDIT && { grep: /@edit/ }) },
    { name: 'publish', grep: /@publish/, dependencies: ['site'] },
  ],
  // CI also writes JSON, for the slow-test report in .github/workflows/ci.yml
  reporter: process.env.CI
    ? [['github'], ['list'], ['json', { outputFile: 'playwright-report/results.json' }]]
    : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
    // on a Mac, a real GPU, as the owner's browser has; headless Chromium renders WebGL in software
    // otherwise, as on CI
    ...(E2E_GPU && { launchOptions: { args: ['--use-angle=metal', '--ignore-gpu-blocklist'] } }),
  },
  webServer: {
    // a fresh copy of the placeholder Books (`pnpm --filter @books/books placeholders` regenerates them), then a
    // production build with the pseudo-language switched on
    command: `${copyStore} && ${buildAndServe}`,
    // a throwaway session secret and a placeholder Allow-list, so e2e can seal its own session; no Google client;
    // a placeholder contact address (baked into the static build, which fails without one, #503);
    // always the placeholder store, even when .env.local points BOOKS_STORE at the Owner's private Books
    env: {
      NEXT_PUBLIC_PSEUDO_LOCALE: '1',
      SESSION_SECRET: E2E_SESSION_SECRET,
      OWNER_EMAILS: E2E_OWNER,
      CONTACT_EMAIL: E2E_CONTACT,
      BOOKS_STORE: store,
    },
    url: `http://localhost:${port}/en`,
    reuseExistingServer: !process.env.CI && !release,
    timeout: 300_000, // a production build, on a loaded machine
  },
});
