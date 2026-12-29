import { NextIntlClientProvider } from 'next-intl';
import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import pl from '../../messages/pl.json' with { type: 'json' };
import { CopyrightLine } from './CopyrightLine';

const html = (props: ComponentProps<typeof CopyrightLine>) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="pl" messages={{ Link: pl.Link }}>
      <CopyrightLine {...props} />
    </NextIntlClientProvider>,
  );
const email = 'contact@example.com';
const address = `<a href="mailto:${email}">${email}</a>`;
const instagramUrl = 'https://example.com/instagram';
const link = `<a href="${instagramUrl}" target="_blank" rel="noopener">Instagram<span aria-hidden="true"> ↗</span><span class="sr-only" lang="pl"> (${pl.Link.newTab})</span></a>`;

describe('the © line (#394)', () => {
  it('without an Instagram address is the © text and the contact address, or that alone', () => {
    expect(html({ texts: { pl: '© Wydawnictwo' }, email })).toBe(
      `<footer><span>© Wydawnictwo</span> · ${address}</footer>`,
    );
    expect(html({ texts: {}, email })).toBe(`<footer>${address}</footer>`);
  });

  it('has the Instagram link between them; only the text it falls back to has its own language', () => {
    expect(html({ texts: { en: '© Publisher' }, instagramUrl, email })).toBe(
      `<footer><span lang="en">© Publisher</span> · ${link} · ${address}</footer>`,
    );
  });

  it('with no © text in any Site language starts with the Instagram link, with no "·" before it', () => {
    expect(html({ texts: { pl: '' }, instagramUrl, email })).toBe(`<footer>${link} · ${address}</footer>`);
  });
});
