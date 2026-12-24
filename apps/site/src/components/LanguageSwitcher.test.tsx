import { NextIntlClientProvider } from 'next-intl';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, expect, test, vi } from 'vitest';
import en from '../../messages/en.json' with { type: 'json' };

vi.mock('next/navigation', () => ({ usePathname: () => '/en' }));
const route = vi.hoisted(() => ({ routeLocale: 'en' }));
vi.mock('../i18n/LocaleProvider', () => ({ useLocaleSwitch: () => route, withLocale: (path: string) => path }));
afterEach(() => vi.unstubAllEnvs());

/** The switcher in English, as the live site builds it: the draft languages are not on offer. */
const switcher = async (routeLocale: string) => {
  route.routeLocale = routeLocale;
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('NEXT_PUBLIC_PSEUDO_LOCALE', '');
  vi.resetModules();
  const { LanguageSwitcher } = await import('./LanguageSwitcher');
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en}>
      <LanguageSwitcher />
    </NextIntlClientProvider>,
  );
};

test('the button stays after a switch from a draft language to English, so focus is not lost (#436)', async () => {
  expect(await switcher('pl')).toContain('aria-label="Language: English (EN)"');
  expect(await switcher('en')).toBe(''); // one language: nothing to switch to
});
