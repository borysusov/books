import { sealData } from 'iron-session';
import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SESSION_COOKIE, callback, devSignIn, getOwner, signIn, signOut } from '../src/index.ts';

// Google is never called: discovery returns a fake issuer whose token endpoint answers from `google.claims`.
const google = vi.hoisted(() => ({ issuer: 'https://accounts.example.test', claims: {} as Record<string, unknown> }));
vi.mock('openid-client', async (importOriginal) => {
  const real = await importOriginal<typeof import('openid-client')>();
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  return {
    ...real,
    discovery: async (_: URL, clientId: string, clientSecret: string) => {
      const config = new real.Configuration(
        {
          issuer: google.issuer,
          authorization_endpoint: `${google.issuer}/auth`,
          token_endpoint: `${google.issuer}/token`,
        },
        clientId,
        clientSecret,
      );
      config[real.customFetch] = async () => {
        const now = Math.floor(Date.now() / 1000);
        const idToken = `${b64({ alg: 'RS256' })}.${b64({ iss: google.issuer, aud: clientId, sub: '1', iat: now, exp: now + 300, ...google.claims })}.sig`;
        return Response.json({ access_token: 'at', token_type: 'Bearer', id_token: idToken });
      };
      return config;
    },
  };
});

// `cookies()` reads and writes this jar; `redirect()` throws like Next's does.
const jar = vi.hoisted(() => new Map<string, { value: string; maxAge?: number }>());
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)!.value } : undefined),
    set: (name: string, value: string, options: { maxAge?: number }) =>
      jar.set(name, { value, maxAge: options.maxAge }),
  }),
}));
vi.mock('next/server', async (importOriginal) => ({ ...(await importOriginal<object>()), connection: async () => {} }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const SECRET = 'test-secret-test-secret-test-secret-0123';
const DAY = 24 * 60 * 60 * 1000;
const seal = (data: object, password = SECRET) => sealData(data, { password, ttl: 30 * 24 * 60 * 60 });

beforeEach(() => {
  vi.stubEnv('GOOGLE_CLIENT_ID', 'client-id');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'client-secret');
  vi.stubEnv('SESSION_SECRET', SECRET);
  vi.stubEnv('OWNER_EMAILS', ' owner@example.com , Second@Example.com');
  vi.stubEnv('SITE_URL', 'https://books.example.test');
  google.claims = { email: 'Owner@Example.com', email_verified: true };
  jar.clear();
});
afterEach(() => vi.unstubAllEnvs());

describe('getOwner', () => {
  test('a sealed session for an Owner on the Allow-list → the email', async () => {
    jar.set(SESSION_COOKIE, { value: await seal({ email: 'owner@example.com', signedInAt: Date.now() - DAY }) });
    expect(await getOwner()).toBe('owner@example.com');
  });

  test('no cookie → null', async () => {
    expect(await getOwner()).toBeNull();
  });

  test('forged cookie → null', async () => {
    jar.set(SESSION_COOKIE, {
      value: await seal(
        { email: 'owner@example.com', signedInAt: Date.now() },
        'another-secret-another-secret-another-1',
      ),
    });
    expect(await getOwner()).toBeNull();
    jar.set(SESSION_COOKIE, { value: 'Fe26.2*garbage' });
    expect(await getOwner()).toBeNull();
  });

  test('signed in more than 30 days ago → null', async () => {
    jar.set(SESSION_COOKIE, { value: await seal({ email: 'owner@example.com', signedInAt: Date.now() - 31 * DAY }) });
    expect(await getOwner()).toBeNull();
  });

  test('removed from the Allow-list → null', async () => {
    jar.set(SESSION_COOKIE, { value: await seal({ email: 'owner@example.com', signedInAt: Date.now() }) });
    vi.stubEnv('OWNER_EMAILS', 'second@example.com');
    expect(await getOwner()).toBeNull();
  });
});

/** Runs sign-in, then comes back to the callback as Google would, with the sign-in cookie. */
async function signInAndReturn({ state }: { state?: string } = {}) {
  const start = await signIn('pl');
  const google = new URL(start.headers.get('location')!);
  const cookie = start.headers
    .getSetCookie()
    .find((c) => c.startsWith('__Host-sign-in='))!
    .split(';')[0]!;
  const back = new URL('https://books.example.test/api/auth/callback');
  back.searchParams.set('code', 'code-from-google');
  back.searchParams.set('state', state ?? google.searchParams.get('state')!);
  return callback(new NextRequest(back, { headers: { cookie } }));
}
const sessionCookie = (res: Response) =>
  res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`) && !/Max-Age=0\b/.test(c));

describe('sign-in', () => {
  test('redirects to Google with openid email profile, state and PKCE, and is noindex', async () => {
    const res = await signIn('pl');
    const url = new URL(res.headers.get('location')!);
    expect(url.origin + url.pathname).toBe(`${google.issuer}/auth`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: 'client-id',
      redirect_uri: 'https://books.example.test/api/auth/callback',
      response_type: 'code',
      scope: 'openid email profile',
      code_challenge_method: 'S256',
    });
    expect(url.searchParams.get('state')).toBeTruthy();
    expect(url.searchParams.get('code_challenge')).toBeTruthy();
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('__Host-sign-in='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Max-Age=600\b/);
  });
});

describe('callback', () => {
  test('an Owner on the Allow-list gets a 30-day session cookie and lands on Edit mode', async () => {
    google.claims = { email: 'SECOND@example.com', email_verified: 'true' };
    const res = await signInAndReturn();
    expect(res.headers.get('location')).toBe('https://books.example.test/pl/edit');
    const cookie = sessionCookie(res)!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(/Max-Age=2592000\b/);
    jar.set(SESSION_COOKIE, { value: decodeURIComponent(cookie.split(';')[0]!.slice(SESSION_COOKIE.length + 1)) });
    expect(await getOwner()).toBe('second@example.com');
  });

  test('an outsider gets no session cookie and the not-allowed message', async () => {
    google.claims = { email: 'outsider@example.com', email_verified: true };
    const res = await signInAndReturn();
    expect(res.headers.get('location')).toBe('https://books.example.test/pl/sign-in/denied');
    expect(sessionCookie(res)).toBeUndefined();
  });

  test('an unverified email is rejected, even on the Allow-list', async () => {
    google.claims = { email: 'owner@example.com', email_verified: false };
    const res = await signInAndReturn();
    expect(res.headers.get('location')).toBe('https://books.example.test/pl/sign-in/denied');
    expect(sessionCookie(res)).toBeUndefined();
  });

  test('a state mismatch is rejected with the sign-in-failed message in the Site language', async () => {
    const res = await signInAndReturn({ state: 'forged' });
    expect(res.headers.get('location')).toBe('https://books.example.test/pl/sign-in/failed');
    expect(sessionCookie(res)).toBeUndefined();
  });

  test('no sign-in cookie is rejected; the proxy picks the Site language for the unprefixed message', async () => {
    const res = await callback(new NextRequest('https://books.example.test/api/auth/callback?code=c&state=s'));
    expect(res.headers.get('location')).toBe('https://books.example.test/sign-in/failed');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(sessionCookie(res)).toBeUndefined();
  });
});

test('sign-out clears the session cookie and goes where it is told', async () => {
  jar.set(SESSION_COOKIE, { value: await seal({ email: 'owner@example.com', signedInAt: Date.now() }) });
  await expect(signOut('/pl')).rejects.toThrow('redirect /pl');
  expect(jar.get(SESSION_COOKIE)).toEqual({ value: '', maxAge: 0 });
  expect(await getOwner()).toBeNull();
});

describe('with neither SESSION_SECRET nor OWNER_EMAILS (#212)', () => {
  beforeEach(() => {
    vi.stubEnv('SESSION_SECRET', '');
    vi.stubEnv('OWNER_EMAILS', '');
  });
  /** `?edit=1` in the dev server: devSignIn's cookie goes into the jar, as the browser would send it back. */
  async function devSignInToJar() {
    const res = await devSignIn(NextResponse.next());
    jar.set(SESSION_COOKIE, { value: res.cookies.get(SESSION_COOKIE)!.value });
  }

  test('the dev server signs in a placeholder Owner with a fixed test secret', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    await devSignInToJar();
    expect(await getOwner()).toBe('owner@example.com');
  });

  test('a production build still refuses: no secret throws, no Allow-list lets no one in', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    jar.set(SESSION_COOKIE, { value: await seal({ email: 'owner@example.com', signedInAt: Date.now() }) });
    await expect(getOwner()).rejects.toThrow('SESSION_SECRET is not set');
    vi.stubEnv('SESSION_SECRET', SECRET);
    expect(await getOwner()).toBeNull();
  });
});
