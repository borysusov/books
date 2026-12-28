import { SESSION_COOKIE } from '@books/auth';
import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { localeCookie, negotiate } from './i18n/negotiate';
import { routing } from './i18n/routing';

const intl = createMiddleware(routing);

export default function proxy(request: NextRequest) {
  const [, first = '', second] = request.nextUrl.pathname.split('/');
  if ((routing.locales as readonly string[]).includes(first)) {
    // Edit mode: a cheap presence check; the screen itself calls getOwner()
    if (second === 'edit' && !request.cookies.has(SESSION_COOKIE)) {
      return NextResponse.redirect(new URL(`/${first}/sign-in`, request.url), 307);
    }
    // otherwise a prefixed URL is never redirected
    return intl(request);
  }
  // next-intl's own detection maps neighbouring languages (best fit); the plan wants exact matches only
  const locale = negotiate(request.headers.get('accept-language'), request.cookies.get(localeCookie)?.value);
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${url.pathname === '/' ? '' : url.pathname}`;
  return NextResponse.redirect(url, 307);
}

export const config = {
  // everything except Next internals, API routes and files with an extension
  matcher: '/((?!api|_next|_vercel|.*\\..*).*)',
};
