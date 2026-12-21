import { devSignIn, devSignOut, SESSION_COOKIE } from '@books/auth';
import createMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { localeCookie, negotiate } from './i18n/negotiate';
import { routing } from './i18n/routing';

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
      // only the home screen and Book screens have an Edit mode screen; any other screen stays where it is
      const toEdit = edit === '1' && (path.length === 0 || path[0] === 'books');
      url.pathname = ['', first, ...(toEdit ? ['edit'] : []), ...path].join('/');
      const res = NextResponse.redirect(url, 307);
      return edit === '1' ? devSignIn(res) : devSignOut(res);
    }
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
  // everything except Next internals, the dev-only lab, API routes and files with an extension
  matcher: '/((?!api|lab|_next|_vercel|.*\\..*).*)',
};
