import { SESSION_COOKIE } from '@books/auth';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import proxy from './proxy';

const get = (path: string, cookie?: string, acceptLanguage?: string) =>
  proxy(
    new NextRequest(`http://localhost${path}`, {
      headers: { ...(cookie && { cookie }), ...(acceptLanguage && { 'accept-language': acceptLanguage }) },
    }),
  );

test.each(['/pl/edit', '/pl/edit/books/x'])('%s without a session cookie → the sign-in route', async (path) => {
  const res = await get(path);
  expect(res.status).toBe(307);
  expect(res.headers.get('location')).toBe('http://localhost/pl/sign-in');
});

test('with a session cookie, Edit mode goes through (the screen itself calls getOwner())', async () => {
  expect((await get('/pl/edit', `${SESSION_COOKIE}=sealed`)).headers.get('location')).toBeNull();
});

test.each([
  ['uk,pl;q=0.8', undefined, '/pl'],
  ['uk-UA', undefined, '/en'], // no neighbouring language: not ru
  ['ru-RU', 'NEXT_LOCALE=be', '/be'], // the language cookie beats Accept-Language
])('bare / with Accept-Language %s, cookie %s → 307 to %s', async (acceptLanguage, cookie, to) => {
  const res = await get('/', cookie, acceptLanguage);
  expect([res.status, res.headers.get('location')]).toEqual([307, `http://localhost${to}`]);
});

test('a prefixed URL is never redirected', async () => {
  expect((await get('/pl', 'NEXT_LOCALE=be', 'ru')).headers.get('location')).toBeNull();
});

test('public Screens are not guarded', async () => {
  expect((await get('/pl/editorial')).headers.get('location')).toBeNull();
});

describe('dev server only: ?edit=1 signs in as an Owner, ?edit=0 signs out (#150)', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SESSION_SECRET', 'unit-only-secret-unit-only-secret-unit-only');
    vi.stubEnv('OWNER_EMAILS', 'owner@example.com');
  });
  afterEach(() => vi.unstubAllEnvs());

  test.each([
    ['/pl?edit=1', 'http://localhost/pl/edit'],
    ['/pl/books/x?edit=1', 'http://localhost/pl/edit/books/x'],
    ['/pl/edit?edit=1', 'http://localhost/pl/edit'],
    ['/pl/sign-in/denied?edit=1', 'http://localhost/pl/sign-in/denied'],
  ])('%s → %s with a session cookie', async (path, location) => {
    const res = await get(path);
    expect(res.headers.get('location')).toBe(location);
    expect(res.cookies.get(SESSION_COOKIE)?.value).toMatch(/^Fe26\./);
  });

  test('?edit=0 → the public screen, the session cookie cleared', async () => {
    const res = await get('/pl/edit/books/x?edit=0', `${SESSION_COOKIE}=sealed`);
    expect(res.headers.get('location')).toBe('http://localhost/pl/books/x');
    expect(res.cookies.get(SESSION_COOKIE)?.value).toBe('');
  });
});
