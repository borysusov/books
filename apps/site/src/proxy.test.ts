import { SESSION_COOKIE } from '@books/auth';
import { NextRequest } from 'next/server';
import { expect, test } from 'vitest';
import proxy from './proxy';

const get = (path: string, cookie?: string) => proxy(new NextRequest(`http://localhost${path}`, { headers: cookie ? { cookie } : {} }));

test.each(['/pl/edit', '/pl/edit/books/x'])('%s without a session cookie → the sign-in route', (path) => {
  const res = get(path);
  expect(res.status).toBe(307);
  expect(res.headers.get('location')).toBe('http://localhost/pl/sign-in');
});

test('with a session cookie, Edit mode goes through (the screen itself calls getOwner())', () => {
  expect(get('/pl/edit', `${SESSION_COOKIE}=sealed`).headers.get('location')).toBeNull();
});

test('public Screens are not guarded', () => {
  expect(get('/pl/editorial').headers.get('location')).toBeNull();
});
