import { createTranslator } from 'next-intl';
import { describe, expect, test } from 'vitest';
import be from '../../messages/be.json';
import en from '../../messages/en.json';
import pl from '../../messages/pl.json';
import ru from '../../messages/ru.json';
import { pseudolocalize } from './pseudo';
import { alternates, negotiate, ownerLocale, pseudoLocale, siteLocales, switcherLocales } from './routing';

type Tree = { [key: string]: string | Tree };
const dictionaries = { ru, be, pl, en } as Record<string, Tree>;
const flatten = (tree: Tree, prefix = ''): [string, string][] =>
  Object.entries(tree).flatMap(([k, v]) =>
    typeof v === 'string' ? [[prefix + k, v] as [string, string]] : flatten(v, `${prefix}${k}.`),
  );

describe('dictionaries', () => {
  const keys = new Set(Object.values(dictionaries).flatMap((d) => flatten(d).map(([k]) => k)));

  test.each(Object.keys(dictionaries))('%s has every key', (locale) => {
    const own = new Set(flatten(dictionaries[locale]!).map(([k]) => k));
    expect([...keys].filter((k) => !own.has(k))).toEqual([]);
  });

  test.each(Object.keys(dictionaries))('%s: every message is valid ICU with all plural forms', (locale) => {
    const forms = locale === 'en' ? ['one', 'other'] : ['one', 'few', 'many', 'other'];
    const t = createTranslator({ locale: locale as 'en', messages: dictionaries[locale]! });
    for (const [key, message] of flatten(dictionaries[locale]!)) {
      expect(
        () => t(key as never, { count: 5, n: 1, m: 2, language: 'be', email: 'owner@example.com' } as never),
        key,
      ).not.toThrow();
      if (message.includes(', plural,'))
        for (const form of forms) expect(message, `${key}: ${form}`).toContain(` ${form} {`);
    }
  });
});

test('pseudolocalize brackets, lengthens and keeps ICU syntax', () => {
  const out = pseudolocalize('{count, plural, one {# book} other {# books}} left');
  expect(out).toMatch(/^\[\{count, plural, one \{# bóók\} other \{# bóóks\}\} léft ~+\]$/);
  expect(pseudolocalize('Try again').length).toBeGreaterThanOrEqual('Try again'.length * 1.4);
  // rich-text tags keep their names, so t.rich still finds them
  expect(pseudolocalize('Not saved. <retry>Try again</retry>')).toMatch(
    /^\[Nót sávéd\. <retry>Try ágáíñ<\/retry> ~+\]$/,
  );
});

test.each([
  ['uk,pl;q=0.8', undefined, 'pl'],
  ['uk', undefined, 'en'],
  ['en-GB,ru;q=0.9', undefined, 'en'],
  ['ru;q=0.5,be;q=0.9', undefined, 'be'],
  ['ru', 'pl', 'pl'],
  ['ru', 'xx', 'ru'],
  [null, undefined, 'en'],
])('negotiate(%s, cookie %s) → %s', (header, cookie, expected) => {
  expect(negotiate(header, cookie)).toBe(expected);
});

test.each([
  ['en', false, ['en']],
  ['ru', false, ['ru', 'en']],
  ['pl', true, ['ru', 'be', 'pl', 'en']],
  ['en-XA', true, ['ru', 'be', 'pl', 'en', 'en-XA']],
] as const)('switcherLocales(%s, showDrafts %s) → %j', (current, showDrafts, expected) => {
  expect(switcherLocales({ current, showDrafts })).toEqual(expected);
});

test('a switch from a draft language to English still offers both, so the switcher stays (#436)', () => {
  expect(switcherLocales({ current: 'en', route: 'pl', showDrafts: false })).toEqual(['pl', 'en']);
});

test('Owner text is English in the pseudo-language and in each Site language its own', () => {
  expect(ownerLocale(pseudoLocale)).toBe('en');
  for (const l of siteLocales) expect(ownerLocale(l)).toBe(l);
});

test('hreflang alternates: the four Site languages and x-default, never the pseudo-language', () => {
  expect(alternates('ru', '/books/x')).toEqual({
    canonical: '/ru/books/x',
    languages: { ru: '/ru/books/x', be: '/be/books/x', pl: '/pl/books/x', en: '/en/books/x', 'x-default': '/books/x' },
  });
  expect(alternates('en', '').languages['x-default']).toBe('/');
});
