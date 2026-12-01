import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { negotiate, routing } from './i18n/routing';

const intl = createMiddleware(routing);

export default function proxy(request: NextRequest) {
  const first = request.nextUrl.pathname.split('/')[1] ?? '';
  // a prefixed URL is never redirected
  if ((routing.locales as readonly string[]).includes(first)) return intl(request);
  // next-intl's own detection maps neighbouring languages (best fit); the plan wants exact matches only
  const locale = negotiate(request.headers.get('accept-language'), request.cookies.get('NEXT_LOCALE')?.value);
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${url.pathname === '/' ? '' : url.pathname}`;
  return NextResponse.redirect(url, 307);
}

export const config = {
  // everything except Next internals, the dev-only lab, API routes and files with an extension
  matcher: '/((?!api|lab|_next|_vercel|.*\\..*).*)',
};
