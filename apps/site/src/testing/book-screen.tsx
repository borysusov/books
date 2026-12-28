// The real Book screen and home screen, with the real curl and a renderer that draws nothing, in the fake browser: what a test presses
// goes in as the browser's own events, and what it reads is what the screen shows. Import it before anything of the site.
import type { Book, PageImage } from '@books/books';
import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { afterEach, vi } from 'vitest';
import be from '../../messages/be.json' with { type: 'json' };
import en from '../../messages/en.json' with { type: 'json' };
import pl from '../../messages/pl.json' with { type: 'json' };
import ru from '../../messages/ru.json' with { type: 'json' };
import { FakeElement, held, installBrowser, layout, page, renderers, send, setScreen, setZoom } from './fake-browser';

vi.mock('three', async (actual) =>
  (await import('./fake-browser')).threeWithoutGpu(await actual<Record<string, unknown>>()),
);
vi.mock('next/font/google', () => {
  const font = () => ({ className: 'font', style: { fontFamily: 'Font' } });
  return { PT_Sans: font, Literata: font };
});
vi.mock('next/link', () => ({
  // as Next's own, it runs the link's `onClick` first, and leaves a click alone that something has prevented
  default: ({ href, onClick, ...props }: ComponentProps<'a'> & { prefetch?: boolean; href: string }) => {
    delete props.prefetch;
    const click = (e: MouseEvent<HTMLAnchorElement>) => {
      onClick?.(e);
      if (!e.defaultPrevented) follow(href);
    };
    return <a {...props} href={href} onClick={click} />;
  },
}));
vi.mock('next/navigation', async (actual) => ({
  ...(await actual<object>()),
  useRouter: () => ({ push: (href: string) => follow(href) }),
}));
/** What a followed link does: the test's site goes there. */
let follow: (href: string) => void = () => {};
// a page load forgets where the Visitor has been (openSite)
type Memory = typeof import('../opening/position-memory');
const tab = vi.hoisted(() => ({}) as { memory: Memory });
const newMemory = async () => {
  vi.resetModules();
  tab.memory = await vi.importActual<Memory>('../opening/position-memory');
};
vi.mock('../opening/position-memory', (): Memory => ({
  pageOf: (slug) => tab.memory.pageOf(slug),
  rememberPage: (slug, pagesShown) => tab.memory.rememberPage(slug, pagesShown),
  showShelf: () => tab.memory.showShelf(),
  shelfSeen: () => tab.memory.shelfSeen(),
  openedFromShelf: (slug) => tab.memory.openedFromShelf(slug),
  rememberOpened: (slug) => tab.memory.rememberOpened(slug),
  cameFrom: () => tab.memory.cameFrom(),
}));
vi.mock('../i18n/LocaleProvider', () => ({ useLocaleSwitch: () => ({ routeLocale: 'en' }) }));
vi.mock('@books/editor', () => ({ useLatestText: () => (_: unknown, text: string) => text }));
vi.mock('../components/BookInfo', () => ({ BookInfo: () => null }));
vi.mock('../components/LanguageSwitcher', () => ({ LanguageSwitcher: () => null }));
vi.mock('@books/ui', () => {
  const Icon = () => null;
  type Props = { disabled?: boolean; onClick?: () => void; children?: ReactNode } & Record<string, unknown>;
  const Button = ({ disabled, onClick, children, ...rest }: Props) => {
    for (const own of ['variant', 'size', 'focusableWhenDisabled']) delete rest[own]; // the design's, not the browser's
    return (
      <button {...rest} aria-disabled={disabled} onClick={disabled ? undefined : onClick}>
        {children}
      </button>
    );
  };
  const icons = { CheckIcon: Icon, ChevronLeftIcon: Icon, ChevronRightIcon: Icon, CopyIcon: Icon };
  return { Button, buttonVariants: () => '', ...icons };
});

installBrowser();
vi.useFakeTimers({
  toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'],
});
const { act, useLayoutEffect } = await import('react');
const { createRoot } = await import('react-dom/client');
const { NextIntlClientProvider } = await import('next-intl');
const { loadCurl } = await import('../opening/Opening');
const { BookScreen } = await import('../app/[locale]/books/[slug]/BookScreen');
const { screenBooks } = await import('../app/[locale]/books/[slug]/screen-books');
const { Shelf } = await import('../widgets/Shelf');
const { keepEarlyTaps } = await import('../widgets/shelf-early');
await loadCurl();

const messages = { ru, be, pl, en };
type SiteLanguage = keyof typeof messages;

const picture = (slug: string, name: string, [w, h]: readonly [number, number]): PageImage => {
  const copy = (long: number) => {
    const k = long / Math.max(w, h);
    const url = `/books/${slug}/${name}-${long}`;
    return { w: Math.round(w * k), h: Math.round(h * k), avif: `${url}.avif`, webp: `${url}.webp` };
  };
  const variants = [copy(1024), copy(2048)];
  return { id: name, hash: name, w, h, variants, thumbs: [copy(256)], blurDataURL: `data:${slug}/${name}` };
};
/** Pages in each Book: with the Cover, the End card and the Back cover a Spread Book has 8 steps, one Page at a time 13. */
export const PAGES = 10;
const SHAPES = [
  { page: [4488, 5669], cover: [4630, 5811] },
  { page: [4488, 5669], cover: [4488, 5669] },
  { page: [6189, 4819], cover: [6723, 5504] },
] as const;
/** The three Books of a test, their names its own: the site remembers each Book's Page by its name, for the whole tab. */
const shelfOf = (test: string, change: (book: Book, i: number) => Partial<Book> = () => ({})): Book[] =>
  SHAPES.map((shape, i) => {
    const slug = `${test}-${i + 1}`;
    const book: Book = {
      id: slug,
      slug,
      status: 'published',
      language: 'ru',
      title: `Title ${i + 1}`,
      titleTranslation: { en: `Placeholder ${i + 1}` },
      description: {},
      cover: picture(slug, 'cover', shape.cover),
      pages: Array.from({ length: PAGES }, (_, n) => picture(slug, `page${n + 1}`, shape.page)),
      pastedown: picture(slug, 'pastedown', shape.page),
      backCover: picture(slug, 'back', shape.cover),
      previewCount: PAGES,
      shelfOrder: i,
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    return { ...book, ...change(book, i) };
  });

/** The Book's box on the screen, as the CSS leaves it: between the bars, or all of a phone's. */
export const bookBox = ({ w, h }: { w: number; h: number }) =>
  h < 500
    ? { x: 48, y: 0, w: w - 96, h: h - 44 }
    : w < 640
      ? { x: 4, y: 44, w: w - 8, h: h - 88 }
      : { x: 4, y: 121.6, w: w - 52, h: h - 169.6 };
layout((el, screen) => (el.closest('.book-drum, .book-view') ? bookBox(screen) : undefined));

export const DESKTOP = { w: 1280, h: 800, coarse: false, reduce: false };
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  held.clear();
  await close?.();
  close = undefined;
  setZoom(1);
  for (const r of renderers.splice(0)) r.forceContextLoss(); // one made ahead is not the next test's
});

/** The home screen on a page load: its early script runs before the rest of the site's code. */
function FirstShelf({ books, language }: { books: Book[]; language: SiteLanguage }) {
  useLayoutEffect(() => {
    if (window.__shelf) return; // it runs once in a page load
    keepEarlyTaps(page().querySelector('.shelf') as unknown as Element);
  }, []);
  return (
    <main className="home">
      <Shelf locale={language} books={books} />
    </main>
  );
}

type Visit = {
  screen?: Partial<typeof DESKTOP>;
  language?: SiteLanguage;
  change?: Parameters<typeof shelfOf>[1];
};
let test = 0;
/** Opens Book `start` of the Shelf by its address and waits until it can be Turned. */
export async function openBook({ start = 0, ...options }: Visit & { start?: number } = {}) {
  const s = await openSite(start, options);
  await s.until(s.canvasShows);
  await s.run(200);
  return s;
}
/** Opens the home screen, on a first visit, and waits for nothing. */
export const openShelf = (options: Visit = {}) => openSite(null, options);

/** Opens the site by the address of Book `start`, or of the home screen (null). Its links work. */
async function openSite(start: number | null, { screen = {}, language = 'en', change }: Visit) {
  await close?.(); // a page load: the page before it is gone
  await newMemory();
  setScreen({ ...DESKTOP, ...screen });
  const shelf = shelfOf(`book${++test}`, change);
  const books = screenBooks(shelf);
  if (start !== null) {
    history.replaceState(null, '', `/${language}/books/${shelf[start]!.slug}`);
    document.title = shelf[start]!.title; // both come with the server's page
  }
  vi.stubGlobal('__shelf', undefined);
  const host = new FakeElement('div');
  page().appendChild(host);
  const root = createRoot(host as unknown as HTMLElement);
  close = async () => {
    await act(async () => root.unmount());
    host.remove();
    await vi.advanceTimersByTimeAsync(2000); // a swipe of the next test is a new one
  };
  /** The Screen shown: a Book's place on the Shelf, or null, the home screen. */
  let shown = start;
  const draw = () =>
    root.render(
      <NextIntlClientProvider locale={language} messages={messages[language]} timeZone="UTC">
        {shown === null ? (
          <FirstShelf books={shelf} language={language} />
        ) : (
          <BookScreen key={shown} books={books} start={shown} />
        )}
      </NextIntlClientProvider>,
    );
  follow = (href) => {
    const i = shelf.findIndex((b) => href.endsWith(`/books/${b.slug}`));
    shown = i < 0 ? null : i;
    history.replaceState(null, '', href);
    draw();
  };
  await act(async () => draw());
  /** The Book's canvas, once it shows. */
  const canvas = () => all('.book-view, .phone-view').find((el) => el.style.visibility !== 'hidden');
  /** What has the pointer since it was pressed, wherever it goes. */
  let pressed: FakeElement | null = null;
  const hidden = (el: FakeElement | null): boolean => !!el && (el.style.display === 'none' || hidden(el.parentElement));
  const all = (selector: string) => host.querySelectorAll(selector).filter((el) => !hidden(el));
  const s = {
    host,
    shelf,
    texts: messages[language].Book,
    find: (selector: string) => all(selector)[0] ?? null,
    /** Lets `ms` pass, frame by frame. */
    run: (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms))),
    /** Lets time pass until `done`, a frame at a time; fails after 10 s. */
    async until(done: () => boolean, each: () => void = () => {}) {
      for (let i = 0; !done(); i++) {
        if (i > 600) throw new Error('never got there');
        await s.run(16);
        each();
      }
    },
    act: (f: () => void) => act(async () => f()),
    /** One event, as the browser sends it. */
    send: (target: FakeElement | null, type: string, init?: Record<string, unknown>) =>
      act(async () => void send(target, type, init)),
    key: (key: string) => s.send(null, 'keydown', { key }),
    click: (el: FakeElement | null) => s.send(el, 'click', { button: 0 }),
    /** A press on Book `i`'s Cover on the Shelf. */
    press: (i: number) => s.click(all('.shelf li')[i]!.querySelector('a')),
    /** A press on the arrow back to the Shelf. */
    back: () => s.click(s.find('.book-bar a')),
    /** What a pointer over the Book is on: its canvas, or where that does not show, what is round it. */
    book: () => canvas() ?? s.find('.book-main')!,
    canvasShows: () => !!canvas(),
    pointer(type: 'down' | 'move' | 'up', x: number, y: number, more: Record<string, unknown> = {}) {
      const on = pressed ?? s.book();
      pressed = type === 'up' ? null : type === 'down' ? on : pressed;
      return s.send(on, `pointer${type}`, {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: type === 'up' ? 0 : 1,
        clientX: x,
        clientY: y,
        ...more,
      });
    },
    /** A press and its release at one place. */
    async tap(x: number, y: number) {
      const on = s.book();
      await s.pointer('down', x, y);
      await s.pointer('up', x, y);
      await s.send(on, 'click', { button: 0, clientX: x, clientY: y });
    },
    /** A slow drag through `points`, held still at the last one; `release` false keeps it held. */
    async drag(points: [number, number][], release = true) {
      const [first, ...rest] = points as [[number, number], ...[number, number][]];
      await s.pointer('down', ...first);
      let at = first;
      for (const to of rest) {
        for (const k of [0.25, 0.5, 0.75, 1]) {
          await s.pointer('move', at[0] + (to[0] - at[0]) * k, at[1] + (to[1] - at[1]) * k);
          await s.run(16);
        }
        at = to;
      }
      await s.run(300); // no flick
      await s.pointer('move', ...at);
      if (release) await s.pointer('up', ...at);
    },
    /** Wheel events [deltaX, deltaY], 16 ms apart, as a trackpad sends them. */
    async wheel(events: (readonly [number, number])[]) {
      for (const [deltaX, deltaY] of events) {
        await s.send(s.book(), 'wheel', { deltaX, deltaY, deltaMode: 0, timeStamp: performance.now() });
        await s.run(16);
      }
    },
    /** The counter's "n / m"; `spoken` is what a screen reader hears of it. */
    counter: () => s.find('.book-counter [aria-hidden]')?.textContent ?? '',
    /** What a phone tells a screen reader of the Page shown: it has no other counter. */
    phoneCounter: () => s.find('.phone-turns p')?.textContent ?? '',
    spoken: () => s.find('.book-counter .sr-only')?.textContent ?? '',
    title: () => s.find('.book-titles h1')!.textContent,
    /** Which Book the dots mark, 0 the first; all of them if not exactly one. */
    dot: () => {
      const marked = s.dots().flatMap((b, i) => (b.getAttribute('aria-current') === 'true' ? [i] : []));
      return marked.length === 1 ? marked[0] : marked;
    },
    dots: () => all('.book-dots button'),
    turnButton: (way: 'prev' | 'next') => all('.book-turns button')[way === 'prev' ? 0 : 1]!,
    /** The drum turns, or a finger holds it. */
    switching: () => !!s.find('.book-main[data-switching]'),
    /** A Sheet moves: the still picture under the canvas is hidden. */
    turning: () => !!s.find('.book-drum[data-sheet-turns]') || s.find('.phone-still')?.style.visibility === 'hidden',
    /** Nothing moves: no drum, no Sheet. */
    settle: async (each?: () => void) => {
      const still = () => s.canvasShows() && !s.switching() && !s.turning();
      await s.until(still, each);
      await s.run(200);
      await s.until(still, each);
    },
    screen: (to: Parameters<typeof setScreen>[0]) => act(async () => setScreen(to)),
  };
  return s;
}
