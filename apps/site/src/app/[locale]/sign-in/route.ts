import { signIn } from '@books/auth';
import { hasLocale } from 'next-intl';
import { routing } from '../../../i18n/routing';

/** Unlinked; Owners bookmark it. Sends them to Google (ADR-0007). */
export async function GET(_: Request, { params }: RouteContext<'/[locale]/sign-in'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return new Response(null, { status: 404 });
  return signIn(locale);
}
