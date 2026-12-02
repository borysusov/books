import { test as base, expect, type BrowserContext } from '@playwright/test';

export * from '@playwright/test';

/**
 * Playwright's `test`, failing any test whose pages throw an uncaught error or leave a promise rejection unhandled
 * (#210): a test passes while the page throws otherwise. It watches the test's own context and any context the test
 * opens with `browser.newContext`. Every e2e file imports `test` and `expect` from here.
 */
export const test = base.extend<{ pageErrors: void }>({
  pageErrors: [
    async ({ context, browser }, use) => {
      const errors: string[] = [];
      const watch = (ctx: BrowserContext) => ctx.on('weberror', (e) => errors.push(e.error().stack ?? String(e.error())));
      watch(context);
      const newContext = browser.newContext;
      browser.newContext = async (...args) => {
        const ctx = await newContext.apply(browser, args);
        watch(ctx);
        return ctx;
      };
      await use();
      browser.newContext = newContext;
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});
