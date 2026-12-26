import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { siteLocales } from '../src/i18n/routing';
import { counter } from './book';
import { hydrated } from './hydrated';
import { expect, test } from './test';

// On the release build only (#365): what the release build leaves out, and every public Screen from its plain files
test.skip(!process.env.E2E_RELEASE, 'the release build only');

test('the release build has no Edit mode, sign-in or api route @unit', async ({ page }) => {
  for (const path of ['/en/edit', '/en/edit/books/placeholder-one', '/en/sign-in', '/api/auth/callback'])
    expect((await page.goto(path))?.status(), path).toBe(404);
});

test('the home screen and every Book load from plain files, with their images, in each Site language @keep', async ({
  page,
}) => {
  test.slow(); // every Book in four languages, in CI's software WebGL
  const failed: string[] = [];
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  for (const locale of siteLocales)
    await test.step(locale, async () => {
      expect((await page.goto(`/${locale}`))?.status()).toBe(200);
      const books = await page
        .getByRole('list')
        .getByRole('link')
        .evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
      expect(books.length).toBeGreaterThan(0);
      // every Cover drawn: its copy came from the build's /books/… files
      for (const img of await page.locator('.shelf img').all()) await expect(img).toHaveJSProperty('complete', true);
      expect(
        await page
          .locator('.shelf img')
          .evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).naturalWidth > 0)),
      ).toBe(true);
      for (const href of books) {
        expect((await page.goto(href))?.status(), href).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        // the viewer reports once its Pages are in
        await expect(counter(page)).toContainText('1 /', { timeout: 15_000 });
      }
    });
  expect(failed).toEqual([]);
});

/**
 * The site behind a server that has lost the files in `gone`, as Cloudflare does for seconds while a Release goes out
 * (#453): it answers 404 with the file's own long cache time. Not `page.route`, which turns the HTTP cache off.
 */
const losing = async (site: string, gone: Set<string>) => {
  const server: Server = createServer((req, res) => {
    void fetch(new URL(req.url!, site)).then(async (answer) => {
      const lost = gone.has(req.url!);
      const headers = {
        'content-type': answer.headers.get('content-type') ?? '',
        'cache-control': answer.headers.get('cache-control') ?? '',
      };
      res.writeHead(lost ? 404 : answer.status, headers).end(lost ? '' : Buffer.from(await answer.arrayBuffer()));
    });
  });
  await new Promise<void>((up) => server.listen(0, up));
  return { url: `http://localhost:${(server.address() as AddressInfo).port}`, close: () => server.close() };
};

/** The first code file of the page that its HTML does not name: it comes later. */
const late = async () => {
  const html = await (await fetch(location.href)).text();
  const code = performance.getEntriesByType('resource').map((r) => new URL(r.name).pathname);
  return code.find((path) => /^\/_next\/static\/.*\.js$/.test(path) && !html.includes(path)) ?? '';
};

for (const { what, path, find, reloads } of [
  {
    what: 'its code',
    path: '/en',
    find: () => document.querySelector<HTMLScriptElement>('script[src]:not([nomodule])')!.src,
    reloads: true,
  },
  {
    what: 'its styles',
    path: '/en',
    find: () => document.querySelector<HTMLLinkElement>('link[rel=stylesheet]')!.href,
    reloads: true,
  },
  {
    what: 'a Cover',
    path: '/en',
    find: () => document.querySelector<HTMLImageElement>('.shelf img')!.currentSrc,
    reloads: false,
  },
  { what: 'code that comes later', path: '/en/books/placeholder-one', find: late, reloads: false },
])
  test(`a page that missed ${what} while a Release went out mends itself on the next visit, though the browser keeps the "not found" for a year (#453) @release`, async ({
    page,
    baseURL,
  }) => {
    const gone = new Set<string>();
    const site = await losing(baseURL!, gone);
    try {
      await page.goto(`${baseURL}${path}`); // another origin, so nothing of it is in the cache of the next
      await hydrated(page);
      await expect.poll(() => page.evaluate(find)).not.toBe('');
      const file = new URL(await page.evaluate(find), baseURL).pathname;
      gone.add(file);
      const missed = page.waitForResponse((r) => new URL(r.url()).pathname === file && r.status() === 404);
      await page.goto(`${site.url}${path}`);
      expect((await missed).headers()['cache-control']).toContain('immutable');
      await page.goto('about:blank'); // the Visitor leaves; the Release is complete
      gone.clear();
      await page.goto(`${site.url}${path}`);
      // what failed is there now: loaded once more, or put in place
      const how = () => (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).type;
      if (reloads) await expect.poll(() => page.evaluate(how).catch(() => '')).toBe('reload');
      await hydrated(page);
      if (path === '/en') {
        await expect(page.locator('.shelf')).toHaveCSS('display', 'grid'); // the site's styles
        const width = () =>
          page
            .locator('.shelf img')
            .first()
            .evaluate((i: HTMLImageElement) => i.naturalWidth);
        await expect.poll(width).toBeGreaterThan(0);
      } else await expect(page.locator('.book-view canvas')).toBeVisible();
      expect(
        await page.evaluate(
          (f) => fetch(f, { cache: 'only-if-cached', mode: 'same-origin' }).then((r) => r.status),
          file,
        ),
      ).toBe(200);
      if (!reloads) expect(await page.evaluate(how)).toBe('navigate');
    } finally {
      site.close();
    }
  });
