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

type Session = { email: string; signedInAt: number };
type SignIn = { state: string; verifier: string; locale: string };

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set (see apps/site/.env.example)`);
  return value;
}
const password = () => env('SESSION_SECRET');
const site = (path: string) => new URL(path, process.env.SITE_URL ?? 'http://localhost:3000');
const callbackUrl = () => site('/api/auth/callback');
// SameSite=Lax, not Strict: the callback is a cross-site redirect from Google
const cookie = (maxAge: number) => ({ httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/', maxAge });

/** The Allow-list is read on every check, so removing an Owner and redeploying locks them out at once. */
function allowed(email: string) {
  const list = (process.env.OWNER_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase());
  return email !== '' && list.includes(email);
}

let google: Promise<oidc.Configuration> | undefined;
function config() {
  google ??= oidc.discovery(new URL('https://accounts.google.com'), env('GOOGLE_CLIENT_ID'), env('GOOGLE_CLIENT_SECRET')).catch((error) => {
    google = undefined;
    throw error;
  });
  return google;
}

/** The signed-in Owner's email, or `null`: no or unreadable cookie, signed in over 30 days ago, or off the Allow-list. */
export async function getOwner(): Promise<string | null> {
  await connection(); // per request: the clock and the current Allow-list decide, never a prerender
  const sealed = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sealed) return null;
  const session = await unsealData<Partial<Session>>(sealed, { password: password(), ttl: SESSION_TTL });
  if (typeof session.email !== 'string' || typeof session.signedInAt !== 'number') return null;
  if (Date.now() - session.signedInAt > SESSION_TTL * 1000) return null;
  return allowed(session.email) ? session.email : null;
}

/** `GET /[locale]/sign-in`: off to Google. `locale` must already be a valid Site language. */
export async function signIn(locale: string): Promise<Response> {
  await connection(); // never prerendered: every visit gets its own `state` and verifier
  const verifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const url = oidc.buildAuthorizationUrl(await config(), {
    redirect_uri: callbackUrl().href,
    scope: 'openid email profile',
    state,
    code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  const res = NextResponse.redirect(url, 303);
  res.headers.set('x-robots-tag', 'noindex');
  res.cookies.set(SIGN_IN_COOKIE, await sealData({ state, verifier, locale } satisfies SignIn, { password: password(), ttl: SIGN_IN_TTL }), cookie(SIGN_IN_TTL));
  return res;
}

/** `GET /api/auth/callback`: Google comes back here. An Owner gets a session; anyone else gets none. */
export async function callback(request: NextRequest): Promise<Response> {
  const sealed = request.cookies.get(SIGN_IN_COOKIE)?.value;
  const pending: Partial<SignIn> = sealed ? await unsealData(sealed, { password: password(), ttl: SIGN_IN_TTL }) : {};
  const done = (res: NextResponse) => (res.cookies.set(SIGN_IN_COOKIE, '', cookie(0)), res);
  if (!pending.state || !pending.verifier || !pending.locale) return done(new NextResponse('Sign-in expired. Open the sign-in page again.', { status: 400 }));

  const configuration = await config(); // a misconfigured site should fail loudly, not as a 400
  let claims: oidc.IDToken | undefined;
  try {
    // the redirect_uri sent to Google, not the internal URL the request reached behind Railway's proxy
    const current = callbackUrl();
    current.search = request.nextUrl.search;
    const tokens = await oidc.authorizationCodeGrant(configuration, current, { pkceCodeVerifier: pending.verifier, expectedState: pending.state, idTokenExpected: true });
    claims = tokens.claims();
  } catch {
    // state mismatch, a refused consent, an invalid ID token
    return done(new NextResponse('Sign-in failed. Open the sign-in page again.', { status: 400 }));
  }

  const verified = claims?.email_verified === true || claims?.email_verified === 'true';
  const email = typeof claims?.email === 'string' ? claims.email.toLowerCase() : '';
  // an outsider: no cookie, nothing logged or stored
  if (!verified || !allowed(email)) return done(NextResponse.redirect(site(`/${pending.locale}/sign-in/denied`), 303));

  const res = done(NextResponse.redirect(site(`/${pending.locale}/edit`), 303));
  res.cookies.set(SESSION_COOKIE, await sealData({ email, signedInAt: Date.now() } satisfies Session, { password: password(), ttl: SESSION_TTL }), cookie(SESSION_TTL));
  return res;
}

/** For a Server Action: clears the session and redirects to `to`, a path the app chose (never user input). */
export async function signOut(to: string): Promise<never> {
  (await cookies()).set(SESSION_COOKIE, '', cookie(0));
  redirect(to);
}
