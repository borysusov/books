import { NextIntlClientProvider } from 'next-intl';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OwnerText } from './OwnerText';

const title = (logo?: string) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="pl" messages={{}}>
      <OwnerText as="h1" texts={{ pl: 'Wydawnictwo', en: 'Publisher' }} logo={logo} documentTitle />
    </NextIntlClientProvider>,
  );

describe('the site title (#408)', () => {
  it('is the logo when there is one, with the title in the Site language as its text alternative', () => {
    const logo = 'data:image/svg+xml,%3Csvg/%3E';
    expect(title(logo)).toBe(`<h1><img src="${logo}" alt="Wydawnictwo" decoding="sync"/></h1>`);
  });

  it('is text without a logo', () => {
    expect(title()).toBe('<h1>Wydawnictwo</h1>');
  });
});
