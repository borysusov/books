import { SESSION_COOKIE } from '@books/auth';
import { NextRequest } from 'next/server';
import { expect, test } from 'vitest';
import proxy from './proxy';

const get = (path: string, cookie?: string, acceptLanguage?: string) =>
  proxy(
    new NextRequest(`http://localhost${path}`, {
      headers: { ...(cookie && { cookie }), ...(acceptLanguage && { 'accept-language': acceptLanguage }) },
    }),
  );

test.each(['/pl/edit', '/pl/edit/books/x'])('%s without a session cookie → the sign-in route', (path) => {
  const res = get(path);
  expect(res.status).toBe(307);
  expect(res.headers.get('location')).toBe('http://localhost/pl/sign-in');
});

test('with a session cookie, Edit mode goes through (the screen itself calls getOwner())', () => {
  expect(get('/pl/edit', `${SESSION_COOKIE}=sealed`).headers.get('location')).toBeNull();
});

test.each([
  ['uk,pl;q=0.8', undefined, '/pl'],
  ['uk-UA', undefined, '/en'], // no neighbouring language: not ru
  ['ru-RU', 'NEXT_LOCALE=be', '/be'], // the language cookie beats Accept-Language
])('bare / with Accept-Language %s, cookie %s → 307 to %s', (acceptLanguage, cookie, to) => {
  const res = get('/', cookie, acceptLanguage);
  expect([res.status, res.headers.get('location')]).toEqual([307, `http://localhost${to}`]);
});

test('a prefixed URL is never redirected', () => {
  expect(get('/pl', 'NEXT_LOCALE=be', 'ru').headers.get('location')).toBeNull();
});

test('public Screens are not guarded', () => {
  expect(get('/pl/editorial').headers.get('location')).toBeNull();
});
