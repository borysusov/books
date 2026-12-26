import { test as base, expect, type BrowserContext, type Page, type PageScreenshotOptions } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export * from '@playwright/test';

/**
 * Every test carries one group (#488, ADR-0009), which says when it runs: `@keep` on every change; the others before a
 * Release, where `@unit` waits to become a unit test and `@film` for the film check. `@screenshots` only saves pictures
 * for a PR. Beside its group, `@edit` marks Edit mode and sign-in, which need the server build.
 * `e2e:keep` also picks a test without a group, so CI fails on one that was forgotten.
 */
const GROUPS = ['@keep', '@unit', '@release', '@film', '@screenshots'];

/**
 * Playwright's `test`, failing any test whose pages throw an uncaught error or leave a promise rejection unhandled
 * (#210): a test passes while the page throws otherwise. It watches the test's own context and any context the test
 * opens with `browser.newContext`. Every e2e file imports `test` and `expect` from here.
 */
export const test = base.extend<{ pullHint: boolean; pageErrors: void; group: void }, { realScreenshots: void }>({
  // `pnpm e2e:real` (#273): a screenshot a test saves goes to the temp folder, never to `screenshots/` in the repo
  realScreenshots: [
    async ({ browser }, use) => {
      if (process.env.E2E_REAL) {
        const page = await browser.newPage();
        const proto = Object.getPrototypeOf(page) as Page;
        const shot = proto.screenshot;
        proto.screenshot = function (this: Page, o?: PageScreenshotOptions) {
          return shot.call(this, o?.path ? { ...o, path: join(tmpdir(), 'books-e2e-real-results', o.path) } : o);
        };
        await page.close();
      }
      await use();
    },
    { scope: 'worker', auto: true },
  ],
  // the Visitor of every test has pulled a Page before, and the corner that would lift by itself at every opening never
  // does, so no hint shows that a Page can be pulled (pull-hint.e2e.ts tests it)
  pullHint: [false, { option: true }],
  group: [
    async ({}, use, { tags }) => {
      expect(
        tags.filter((t) => GROUPS.includes(t)),
        'the test has one group (e2e/test.ts)',
      ).toHaveLength(1);
      await use();
    },
    { auto: true },
  ],
  pageErrors: [
    async ({ context, browser, pullHint }, use) => {
      const errors: string[] = [];
      const watch = async (ctx: BrowserContext) => {
        ctx.on('weberror', (e) => errors.push(e.error().stack ?? String(e.error())));
        if (pullHint) return;
        await ctx.addInitScript(() => {
          const later = window.setTimeout;
          const STILL_MS = 1100; // PullHint.tsx
          window.setTimeout = ((f: () => void, ms?: number, ...args: unknown[]) =>
            ms === STILL_MS ? 0 : later(f, ms, ...args)) as typeof setTimeout;
          try {
            localStorage.setItem('pulled', '1');
          } catch {} // about:blank has none
        });
      };
      await watch(context);
      const newContext = browser.newContext;
      browser.newContext = async (...args) => {
        const ctx = await newContext.apply(browser, args);
        await watch(ctx);
        return ctx;
      };
      await use();
      browser.newContext = newContext;
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});
