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
const instagramUrl = 'https://example.com/instagram';
const link = `<a href="${instagramUrl}" target="_blank" rel="noopener">Instagram<span aria-hidden="true"> ↗</span><span class="sr-only" lang="pl"> (${pl.Link.newTab})</span></a>`;

describe('the © line (#394)', () => {
  it('without an Instagram address is the © text alone, and nothing when that is empty', () => {
    expect(html({ texts: { pl: '© Wydawnictwo' } })).toBe('<footer>© Wydawnictwo</footer>');
    expect(html({ texts: { en: '© Publisher' } })).toBe('<footer lang="en">© Publisher</footer>');
    expect(html({ texts: {} })).toBe('');
  });

  it('with an address ends with the Instagram link; only the text it falls back to has its own language', () => {
    expect(html({ texts: { en: '© Publisher' }, instagramUrl })).toBe(
      `<footer><span lang="en">© Publisher</span> · ${link}</footer>`,
    );
  });

  it('with an address but no © text in any Site language is the link alone, with no "·"', () => {
    expect(html({ texts: { pl: '' }, instagramUrl })).toBe(`<footer>${link}</footer>`);
  });
});
