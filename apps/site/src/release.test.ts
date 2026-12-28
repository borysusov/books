import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { NextConfig } from 'next';
import { afterEach, expect, test, vi } from 'vitest';

// The release build (#365, ADR-0010) is plain files and leaves out every route that needs a server. Next picks a
// route file by its name, `<page|route|layout|…>.<one of pageExtensions>`; this reads the routes each build gets.

const APP = join(import.meta.dirname, 'app');
const SPECIAL = ['page', 'route', 'layout', 'template', 'default', 'not-found', 'error', 'loading'];

async function config(release: boolean): Promise<NextConfig> {
  vi.resetModules();
  vi.stubEnv('RELEASE', release ? '1' : '');
  return (await import('../next.config')).default as NextConfig;
}

/** Every route file Next takes from src/app with these page extensions, as `<folder>/<name>`. */
function routes(extensions: string[]) {
  return readdirSync(APP, { recursive: true, encoding: 'utf8' }).flatMap((file) => {
    const base = file.split(sep).pop()!;
    const name = SPECIAL.find((s) => extensions.some((ext) => base === `${s}.${ext}`));
    return name ? [relative(APP, join(APP, file)).split(sep).slice(0, -1).concat(name).join('/')] : [];
  });
}

const SERVER_ONLY = /(^|\/)(edit|sign-in|api)(\/|$)|^books\/\[\.\.\.key\]/;

afterEach(() => vi.unstubAllEnvs());

test('only the release build is a static export; neither has Cache Components, so both behave alike', async () => {
  const [release, server] = [await config(true), await config(false)];
  expect([release.output, server.output]).toEqual(['export', undefined]);
  expect([release.cacheComponents, server.cacheComponents]).toEqual([undefined, undefined]);
  expect([release.experimental?.useCache, server.experimental?.useCache]).toEqual([true, true]);
});

test('the release build has no Edit mode, sign-in or api route, nor the Web copies’ Route Handler', async () => {
  const release = routes((await config(true)).pageExtensions!);
  expect(release.filter((r) => SERVER_ONLY.test(r))).toEqual([]);
  // the public Screens are all there, each route once
  expect(release).toEqual(
    expect.arrayContaining(['[locale]/page', '[locale]/books/[slug]/page', '[locale]/[...rest]/page']),
  );
  expect(new Set(release).size).toBe(release.length);
});

test('the server build (dev, e2e) keeps them all, each route once', async () => {
  const server = routes((await config(false)).pageExtensions!);
  for (const r of ['[locale]/edit/page', '[locale]/sign-in/route', 'api/auth/callback/route', 'books/[...key]/route'])
    expect(server).toContain(r);
  expect(new Set(server).size).toBe(server.length);
});
