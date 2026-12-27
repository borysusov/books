// A press on the home screen before the page's script runs (#431), as the page meets it: the server's own HTML with only the
// early script, a press, and then React taking the real buttons over. The rules of what is kept are in shelf-early.test.ts.
import { afterEach, expect, test, vi } from 'vitest';
import en from '../../messages/en.json' with { type: 'json' };
import { FakeElement, fromHtml, installBrowser, page } from '../testing/fake-browser';

vi.mock('next/font/google', () => ({ Literata: () => ({ className: 'font', style: { fontFamily: 'Font' } }) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/en' }));
vi.mock('../i18n/LocaleProvider', () => ({
  useLocaleSwitch: () => ({ routeLocale: 'en', setLocale: () => {} }),
  withLocale: (path: string) => path,
}));
vi.mock('@books/editor', () => ({ useLatestText: () => (_: unknown, text: string) => text, EditableText: () => null }));
installBrowser();
const { act } = await import('react');
const { hydrateRoot } = await import('react-dom/client');
const { renderToString } = await import('react-dom/server');
const { NextIntlClientProvider } = await import('next-intl');
const { BookInfo } = await import('./BookInfo');
const { LanguageSwitcher } = await import('./LanguageSwitcher');
const { keepEarlyTaps, playEarlyTap } = await import('../widgets/shelf-early');

const book = {
  ...{ slug: 'placeholder-one', title: 'Title 1', language: 'ru' as const },
  ...{ titleTranslation: {}, description: { en: 'Description 1' } },
};
const opened = vi.fn();
let close: () => void;
afterEach(() => act(async () => close()));

/** The home screen's HTML, its ⓘ, language menu and Cover to press, and `run`: the site's code arrives. */
const serverPage = () => {
  const home = (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <LanguageSwitcher />
      <ul>
        <li suppressHydrationWarning>
          <a href={`/en/books/${book.slug}`} onClick={opened} />
          <BookInfo book={book} />
        </li>
      </ul>
    </NextIntlClientProvider>
  );
  vi.stubGlobal('__shelf', undefined);
  const host = new FakeElement('div');
  fromHtml(host, renderToString(home));
  page().replaceChildren(host);
  const ul = host.querySelector('ul')!;
  keepEarlyTaps(ul as unknown as Element);
  const run = async () => {
    const recovered = vi.fn();
    await act(async () => {
      const root = hydrateRoot(host as unknown as HTMLElement, home, { onRecoverableError: recovered });
      close = () => root.unmount();
    });
    expect(recovered).not.toHaveBeenCalled(); // the buttons pressed are the ones React has
    await act(async () => playEarlyTap(ul as unknown as HTMLElement));
  };
  return { info: ul.querySelector('button')!, menu: host.querySelector('button')!, cover: ul.querySelector('a')!, run };
};
const shown = (role: string) => page().querySelector(`[role=${role}]`);

test('one press on ⓘ before the page’s script runs opens the Book info', async () => {
  const { info, run } = serverPage();
  info.click();
  expect(shown('dialog')).toBeNull();
  await run();
  expect(shown('dialog')!.textContent).toContain('Description 1');
  expect(shown('menu')).toBeNull();
});

test('one press on the language menu before the page’s script runs opens it', async () => {
  const { menu, run } = serverPage();
  menu.click();
  expect(shown('menu')).toBeNull();
  await run();
  expect(shown('menu')).not.toBeNull();
  expect(shown('dialog')).toBeNull();
});

test('a press on ⓘ and then on a Cover, before the page’s script runs, opens only the Book', async () => {
  const { info, cover, run } = serverPage();
  info.click();
  cover.click();
  expect(opened).not.toHaveBeenCalled();
  await run();
  expect(opened).toHaveBeenCalledOnce();
  expect(shown('dialog')).toBeNull();
});
