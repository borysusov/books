// Owner sign-in with Google into a stateless cookie (ADR-0007, "Sign-in" in docs/plan.md). Server only.
import { sealData, unsealData } from 'iron-session';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { connection, NextResponse, type NextRequest } from 'next/server';
import * as oidc from 'openid-client';

/** The Owner's session. `proxy.ts` checks only that it is present; everything else calls `getOwner()`. */
export const SESSION_COOKIE = '__Host-owner';
/** `state`, the PKCE verifier and the Site language, between sign-in and the callback. */
const SIGN_IN_COOKIE = '__Host-sign-in';
const SESSION_TTL = 30 * 24 * 60 * 60; // seconds: 30 days from sign-in, never extended
const SIGN_IN_TTL = 10 * 60;

type Session = { email: string };
type SignIn = { state: string; verifier: string; locale: string };

/** `pnpm dev` works with no setup (#212): these stand in for unset values there, and only there. */
const DEV_DEFAULTS: Record<string, string> = {
  SESSION_SECRET: 'dev-only-secret-dev-only-secret-dev-only',
  OWNER_EMAILS: 'owner@example.com',
};
const devDefault = (name: string) => (process.env.NODE_ENV === 'development' ? DEV_DEFAULTS[name] : undefined);
function env(name: string) {
  const value = process.env[name] || devDefault(name);
  if (!value) throw new Error(`${name} is not set (see apps/site/.env.example)`);
  return value;
}
const password = () => env('SESSION_SECRET');
const siteUrl = (path: string) => new URL(path, process.env.SITE_URL ?? 'http://localhost:3000');
const callbackUrl = () => siteUrl('/api/auth/callback');
// SameSite=Lax, not Strict: the callback is a cross-site redirect from Google
const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
  maxAge,
});
/** Sets a cookie in `jar`, sealed with SESSION_SECRET; cookie and seal alike expire after `ttl` seconds. */
async function setSealed(jar: Pick<NextResponse['cookies'], 'set'>, name: string, data: Session | SignIn, ttl: number) {
  jar.set(name, await sealData(data, { password: password(), ttl }), cookieOptions(ttl));
}

/** The Allow-list is read on every check, so removing an Owner and redeploying locks them out at once. */
const ownerEmails = () =>
  (process.env.OWNER_EMAILS || devDefault('OWNER_EMAILS') || '').split(',').map((e) => e.trim().toLowerCase());
function allowed(email: string) {
  return email !== '' && ownerEmails().includes(email);
}

const googleClient = () =>
  oidc.discovery(new URL('https://accounts.google.com'), env('GOOGLE_CLIENT_ID'), env('GOOGLE_CLIENT_SECRET'));

/** The signed-in Owner's email, or `null`: no or unreadable cookie, signed in over 30 days ago, or off the Allow-list. */
export async function getOwner(): Promise<string | null> {
  await connection(); // per request: the clock and the current Allow-list decide, never a prerender
  const sealed = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sealed) return null;
  const session = await unsealData<Partial<Session>>(sealed, { password: password(), ttl: SESSION_TTL });
  return session.email && allowed(session.email) ? session.email : null;
}

/**
 * `GET /[locale]/sign-in`: off to Google. `locale` must already be a valid Site language. The dev server without a Google
 * client signs in the first Owner on the Allow-list instead.
 */
export async function signIn(locale: string): Promise<Response> {
  await connection(); // never prerendered: every visit gets its own `state` and verifier
  if (process.env.NODE_ENV === 'development' && !process.env.GOOGLE_CLIENT_ID) {
    await setSealed(await cookies(), SESSION_COOKIE, { email: ownerEmails()[0]! }, SESSION_TTL);
    redirect(`/${locale}/edit`);
  }
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const url = oidc.buildAuthorizationUrl(await googleClient(), {
    redirect_uri: callbackUrl().href,
    scope: 'openid email profile',
    state,
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  const res = NextResponse.redirect(url, 303);
  res.headers.set('x-robots-tag', 'noindex');
  await setSealed(res.cookies, SIGN_IN_COOKIE, { state, verifier, locale }, SIGN_IN_TTL);
  return res;
}

/** `GET /api/auth/callback`: Google comes back here. An Owner gets a session; anyone else gets none. */
export async function callback(request: NextRequest): Promise<Response> {
  const sealed = request.cookies.get(SIGN_IN_COOKIE)?.value;
  const pending: Partial<SignIn> = sealed ? await unsealData(sealed, { password: password(), ttl: SIGN_IN_TTL }) : {};
  // every outcome ends the attempt: the sign-in cookie goes, and nothing here is indexed
  const finish = (path: string) => {
    const res = NextResponse.redirect(siteUrl(path), 303);
    res.headers.set('x-robots-tag', 'noindex');
    res.cookies.set(SIGN_IN_COOKIE, '', cookieOptions(0));
    return res;
  };
  // without the sign-in cookie the Site language is unknown: the unprefixed path lets the proxy pick it
  if (!pending.state || !pending.verifier || !pending.locale) return finish('/sign-in/failed');

  const client = await googleClient(); // a misconfigured site should fail loudly, not as "sign-in failed"
  let claims: oidc.IDToken | undefined;
  try {
    // the redirect_uri sent to Google, not the internal URL the request reached behind Railway's proxy
    const current = callbackUrl();
    current.search = request.nextUrl.search;
    const tokens = await oidc.authorizationCodeGrant(client, current, {
      pkceCodeVerifier: pending.verifier,
      expectedState: pending.state,
      idTokenExpected: true,
    });
    claims = tokens.claims();
  } catch {
    // state mismatch, a refused consent, an invalid ID token
    return finish(`/${pending.locale}/sign-in/failed`);
  }

  const verified = claims?.email_verified === true || claims?.email_verified === 'true';
  const email = typeof claims?.email === 'string' ? claims.email.toLowerCase() : '';
  // not an Owner: no cookie, nothing logged or stored
  if (!verified || !allowed(email)) return finish(`/${pending.locale}/sign-in/denied`);

  const res = finish(`/${pending.locale}/edit`);
  await setSealed(res.cookies, SESSION_COOKIE, { email }, SESSION_TTL);
  return res;
}

/** For a Server Action: clears the session and redirects to `to`, a path the app chose (never user input). */
export async function signOut(to: string): Promise<never> {
  (await cookies()).set(SESSION_COOKIE, '', cookieOptions(0));
  redirect(to);
}
