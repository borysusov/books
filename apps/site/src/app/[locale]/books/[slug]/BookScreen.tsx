'use client';

import { pickForDevice, type ImageVariant } from '@books/page-curl/pick';
import { Button, buttonVariants, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type CSSProperties } from 'react';
import { LanguageSwitcher } from '../../../../components/LanguageSwitcher';
import { Link } from '../../../../i18n/navigation';
import { BookViewer, EndCard, forBook, REDUCE, remembered, useMedia, WIDE } from './BookViewer';
import { BOUNCE, stepSwitch, type Spring } from './switch';

/** What the Book screen needs of a Book; the server sends every Book on the Shelf, in Shelf order. */
export type ScreenBook = {
  slug: string;
  /** The printed Title, in the Book language (ADR-0005). */
  title: string;
  language: 'be' | 'ru';
  layout: 'single' | 'spread';
  translated: string | undefined;
  /** `lang` only when the text is not in the Site language (a fallback). */
  description: { lang: string | undefined; text: string } | undefined;
  /** Page images, Cover first, each as its web copies (smallest first), and the blur placeholder of each. */
  pages: ImageVariant[][];
  blurs: string[];
  /** The Cover's width / height. */
  aspect: number;
  /** The End card's `mailto:` link; without one the End card has no e-mail button. */
  contactHref: string | undefined;
};

/**
 * A Switch in progress: the cube turns from Book `from` to Book `to` (`to === from`: the bounce at the first or last
 * Book). Once `settled`, the incoming face stays in place of the viewer until the viewer has that Book's pages in.
 */
type Switching = { from: number; to: number; dir: 1 | -1; settled: boolean; box: Box };

/** The Book's box (the viewer's), CSS px. */
type Box = { w: number; h: number };

/** Page `i` of a Book as the web copy the curl loads for it in `box`, so a static face and the curl share the cache. */
function copyUrl(book: ScreenBook, i: number, spread: boolean, box: Box) {
  const a = spread ? 2 * book.aspect : book.aspect; // the viewer fits the Page, or the Spread, in its box
  const h = Math.min(box.h, box.w / a);
  return pickForDevice(book.pages[i]!, Math.max(spread ? (h * a) / 2 : h * a, h)).url;
}

/**
 * The Book screen: top bar, Title rows, the Book, and the Book dots. A Switch (dots, ↑/↓) moves to another Book
 * in place, like a cube turning on a spring, and replaces the URL, so Back still returns to the home screen.
 */
export function BookScreen({ books, start }: { books: ScreenBook[]; start: number }) {
  const t = useTranslations('Book');
  const locale = useLocale();
  const reduce = useMedia(REDUCE);
  const wide = useMedia(WIDE);
  /** The Book the screen is on (Title rows, dots, URL). */
  const [index, setIndex] = useState(start);
  /** The Book in the viewer: it changes only once the cube has settled, so the rest of a Book loads after it. */
  const [shown, setShown] = useState(start);
  const [switching, setSwitching] = useState<Switching | null>(null);
  const cube = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const viewBox = (): Box => {
    const r = main.current?.querySelector('.book-view')?.getBoundingClientRect();
    return { w: r?.width ?? 0, h: r?.height ?? 0 };
  };
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  /** Spin the cube from `from` to `to` (or bounce, `dir` towards the missing neighbour) on the spring. */
  const spin = (from: number, to: number, dir: 1 | -1) => {
    const bounce = to === from;
    if (reduce && bounce) return; // nothing to show
    const settle = () => {
      if (bounce) return setSwitching(null);
      setSwitching({ from, to, dir, settled: true, box });
      setShown(to);
    };
    const box = viewBox();
    setSwitching({ from, to, dir, settled: false, box });
    if (reduce) return settle(); // an instant change: the incoming face stands in until the viewer is ready
    const s: Spring = { x: 0, v: bounce ? dir * BOUNCE : 0 };
    let last = performance.now();
    const frame = (now: number) => {
      const done = stepSwitch(s, bounce ? 0 : dir, (now - last) / 1000);
      last = now;
      cube.current?.style.setProperty('--turn', String(s.x));
      if (done) settle();
      else raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
  };

  /** Switch to Book `to`; past the first or last Book, bounce. One Switch at a time. */
  const switchTo = (to: number) => {
    if ((switching && !switching.settled) || to === index) return;
    const dir = to > index ? 1 : -1;
    const book = books[to];
    // no bounce while the incoming Book loads: its static face must stay until the viewer has it
    if (!book) return switching ? undefined : spin(index, index, dir);
    setIndex(to);
    // Next.js keeps its router in step with a direct `replaceState`
    history.replaceState(null, '', `/${locale}/books/${book.slug}`);
    document.title = book.title;
    spin(index, to, dir);
  };

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!forBook(e)) return;
    if (e.key === 'ArrowDown') switchTo(index + 1);
    else if (e.key === 'ArrowUp') switchTo(index - 1);
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // the neighbours' Cover and first Page, so their face is ready when a Switch starts
  useEffect(() => {
    const box = viewBox();
    for (const b of [books[index - 1], books[index + 1]]) {
      for (const i of b ? [0, 1] : []) new Image().src = copyUrl(b!, i, b!.layout === 'spread' && wide, box);
    }
  }, [books, index, wide]);

  // the viewer has the incoming Book's pages in: the curl takes over from the cube's static face
  const onReady = useCallback(() => setSwitching((s) => (s?.settled ? null : s)), []);

  const book = books[index]!;
  const viewing = books[shown]!;
  const face = (i: number, box: Box) => <Face book={books[i]!} spread={books[i]!.layout === 'spread' && wide} box={box} />;
  return (
    <main className="book-screen">
      <header className="book-bar">
        <Link href="/" className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'no-underline' })} aria-label={t('back')}>
          <span aria-hidden className="glyph">‹</span>
        </Link>
        <div>
          {book.description && (
            <Sheet>
              <SheetTrigger render={<Button variant="ghost" size="icon" aria-label={t('info')} />}>
                <span aria-hidden className="glyph">ⓘ</span>
              </SheetTrigger>
              <SheetContent side="bottom" closeLabel={t('close')}>
                <SheetHeader>
                  <SheetTitle lang={book.language}>{book.title}</SheetTitle>
                  <SheetDescription lang={book.description.lang}>{book.description.text}</SheetDescription>
                </SheetHeader>
              </SheetContent>
            </Sheet>
          )}
          <LanguageSwitcher />
        </div>
      </header>
      {/* live: a Switch announces the new Title */}
      <div className="book-titles" aria-live="polite">
        {/* the printed Title stays in the Book language (ADR-0005) */}
        <h1 lang={book.language}>{book.title}</h1>
        {book.translated && <p>{book.translated}</p>}
        <p className="secondary">{t('language', { language: book.language })}</p>
      </div>
      <div ref={main} className="book-main">
        <BookViewer key={viewing.slug} slug={viewing.slug} layout={viewing.layout} pages={viewing.pages} contactHref={viewing.contactHref} hidden={!!switching} onReady={onReady}>
          {switching && (
            <div ref={cube} className="cube" aria-hidden inert style={{ '--dir': switching.dir, '--turn': switching.settled ? switching.dir : undefined } as CSSProperties}>
              <div className="cube-body">
                <div className="cube-face" data-face="from">
                  {face(switching.from, switching.box)}
                </div>
                {switching.to !== switching.from && (
                  <div className="cube-face" data-face="to">
                    {face(switching.to, switching.box)}
                  </div>
                )}
              </div>
            </div>
          )}
        </BookViewer>
        <nav className="book-dots" aria-label={t('books')}>
          {books.map((b, i) => (
            <Button key={b.slug} variant="ghost" size="icon" aria-label={b.title} lang={b.language} aria-current={i === index} onClick={() => switchTo(i)}>
              <span aria-hidden className="dot" />
            </Button>
          ))}
        </nav>
      </div>
    </main>
  );
}

/** A cube face: a static image of what the viewer shows of a Book, at its remembered Page (else the Cover). */
function Face({ book, spread, box }: { book: ScreenBook; spread: boolean; box: Box }) {
  const n = remembered.get(book.slug) ?? 0; // Pages shown
  const count = book.pages.length;
  // a Spread shows whole Sheets turned: the left Page is the back of the last one, blank when that back is not public
  const m = spread ? Math.min(2 * Math.ceil(n / 2), count) : n;
  const page = (i: number) =>
    i < count ? (
      // the exact URL the curl loads, so a prefetched or already seen Page comes from the cache
      // eslint-disable-next-line @next/next/no-img-element
      <img src={copyUrl(book, i, spread, box)} alt="" style={{ backgroundImage: `url(${book.blurs[i]})` }} />
    ) : (
      <EndCard contactHref={book.contactHref} />
    );
  return (
    <div className="cube-page" style={{ '--aspect': spread ? 2 * book.aspect : book.aspect } as CSSProperties}>
      {spread && (m === 0 || m % 2 ? <div /> : page(m - 1))}
      {page(m)}
    </div>
  );
}
