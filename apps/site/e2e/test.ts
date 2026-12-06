import { test as base, expect, type BrowserContext, type Page, type PageScreenshotOptions } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export * from '@playwright/test';

/**
 * Playwright's `test`, failing any test whose pages throw an uncaught error or leave a promise rejection unhandled
 * (#210): a test passes while the page throws otherwise. It watches the test's own context and any context the test
 * opens with `browser.newContext`. Every e2e file imports `test` and `expect` from here.
 */
export const test = base.extend<{ pageErrors: void }, { realScreenshots: void }>({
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
  pageErrors: [
    async ({ context, browser }, use) => {
      const errors: string[] = [];
      const watch = (ctx: BrowserContext) =>
        ctx.on('weberror', (e) => errors.push(e.error().stack ?? String(e.error())));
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

/**
 * The bound for an assertion on a duration (a Turn after the grow, a settle time, a gap between frames): `ms` as on a
 * real GPU, 25 times that on software WebGL (CI's SwiftShader), where one frame takes ~0.3–1 s, so a bound of a few
 * frames failed CI however early the motion was ready (#254, #263, #266). Every duration assertion in e2e goes through
 * it (#271); on a real GPU the bound stays tight, and smoothness is judged on the real Books there (`docs/plan.md`).
 */
export const frameBudget = async (page: Page, ms: number) => {
  const software = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    if (!gl) return true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software/i.test(renderer);
  });
  return software ? ms * 25 : ms;
};
