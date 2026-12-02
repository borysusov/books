import { devSignIn, SESSION_COOKIE } from '@books/auth';
import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { negotiate, routing } from './i18n/routing';

const intl = createMiddleware(routing);

export default async function proxy(request: NextRequest) {
  const [, first = '', second, ...rest] = request.nextUrl.pathname.split('/');
  if ((routing.locales as readonly string[]).includes(first)) {
    // `next build` inlines NODE_ENV, so a production build drops this branch: `?edit=1` is only a dev switch (#150)
    const edit = request.nextUrl.searchParams.get('edit');
    if (process.env.NODE_ENV === 'development' && (edit === '1' || edit === '0')) {
      const url = request.nextUrl.clone();
      url.searchParams.delete('edit');
      const path = (second === 'edit' ? rest : [second, ...rest]).filter(Boolean);
      url.pathname = ['', first, ...(edit === '1' ? ['edit'] : []), ...path].join('/');
      return devSignIn(NextResponse.redirect(url, 307), edit === '1');
    }
    // Edit mode: a cheap presence check; the screen itself calls getOwner()
    if (second === 'edit' && !request.cookies.has(SESSION_COOKIE)) {
      return NextResponse.redirect(new URL(`/${first}/sign-in`, request.url), 307);
    }
    // otherwise a prefixed URL is never redirected
    return intl(request);
  }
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
