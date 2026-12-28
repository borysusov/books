import { NextIntlClientProvider } from 'next-intl';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import en from '../../messages/en.json' with { type: 'json' };
import { LanguageSwitcher } from './LanguageSwitcher';

vi.mock('next/navigation', () => ({ usePathname: () => '/en' }));
vi.mock('../i18n/LocaleProvider', () => ({ useLocaleSwitch: () => ({}), withLocale: (path: string) => path }));

test('the language button names itself and the language it shows', () => {
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en}>
      <LanguageSwitcher />
    </NextIntlClientProvider>,
  );
  expect(html).toContain('aria-label="Language: English, EN"');
});
