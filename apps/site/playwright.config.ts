import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 3100); // override to run worktrees side by side

export default defineConfig({
  testDir: 'e2e',
  testMatch: '**/*.e2e.ts',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: { baseURL: `http://localhost:${port}`, ...devices['Desktop Chrome'] },
  webServer: {
    // placeholder Books in the local store, then a production build with the pseudo-language switched on
    command: `pnpm --filter @books/books seed && next build && next start -p ${port}`,
    env: { NEXT_PUBLIC_PSEUDO_LOCALE: '1' },
    url: `http://localhost:${port}/en`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
