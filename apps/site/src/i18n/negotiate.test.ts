import { runInNewContext } from 'node:vm';
import { expect, test } from 'vitest';
import { firstVisitScript, negotiate } from './negotiate';

/** Runs the release build's `/` script (#365) in a bare browser-like context; returns where it went. */
function firstVisit(languages: string[] | undefined, cookie = '', language = languages?.[0] ?? '') {
  let to: string | undefined;
  runInNewContext(firstVisitScript(), {
    navigator: { languages, language },
    document: { cookie },
    location: { search: '', hash: '', replace: (url: string) => (to = url) },
  });
  return to;
}

test.each([
  [['uk', 'pl'], '', '/pl'],
  [['uk'], '', '/en'], // no neighbouring language
  [['en-GB', 'ru'], '', '/en'], // primary subtag only
  [['ru'], 'NEXT_LOCALE=be', '/be'], // the language cookie beats the browser's languages
  [['ru'], 'other=1; NEXT_LOCALE=pl; more=2', '/pl'],
  [['ru'], 'NEXT_LOCALE=xx', '/ru'], // a cookie that is no Site language is ignored
  [['be-BY'], 'MY_NEXT_LOCALE=pl', '/be'], // only that exact cookie
])('/ in a browser with languages %j and cookies %j goes to %s', (languages, cookie, to) => {
  expect(firstVisit(languages, cookie)).toBe(to);
});

test('a browser without navigator.languages falls back to navigator.language', () => {
  expect(firstVisit(undefined, '', 'pl-PL')).toBe('/pl');
});

test('the browser runs the same rule as proxy.ts: its languages in order, as Accept-Language lists them', () => {
  for (const languages of [['uk', 'pl'], ['de', 'en-US', 'ru'], ['be'], ['fr']])
    expect(firstVisit(languages)).toBe(`/${negotiate(languages.join(','), undefined)}`);
});
