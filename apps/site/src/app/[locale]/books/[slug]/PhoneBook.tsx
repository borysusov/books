'use client';

import { fadeOf, MIDDLE, placeCrop, stripsAt, WHOLE, type Stop, type Strip } from '@books/page-curl/crop';
import { openAt, type Rect } from '@books/page-curl/frame';
import type { Full, PageCurlHandle } from '@books/page-curl/react';
import { onZoom, zoomed } from '@books/page-curl/zoom';
import { Button, buttonVariants, ChevronLeftIcon } from '@books/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import { loadEndCardFont, showEndCardFont } from '../../../../end-card';
import { useLocaleSwitch } from '../../../../i18n/LocaleProvider';
import { Opening, REDUCE, ScreenFade, shelfCover, useMedia } from '../../../../opening/Opening';
import { holdBars, leaveBars, showBars } from '../../../../opening/bars';
import {
  bookShown,
  closeBook,
  letGo,
  liftBack,
  watchPinch,
  neverMind,
  pressBack,
} from '../../../../opening/book-opens';
import { glass, glassBars, stopPlace, phoneCopy, phoneView, type Size } from '../../../../opening/phone';
import { loadPicture, Picture } from '../../../../opening/Picture';
import { registerViewer, rememberOpened, rememberPage, shelfSeen } from '../../../../opening/position-memory';
import { rememberPulled } from '../../../../opening/pulled';
import type { ScreenBook } from './BookScreen';
import { EndCard, forBook, PageCurl, REDUCED, useAfterTransition, useCurlLoaded, useNextFrame } from './BookViewer';
import { PullHint } from './PullHint';
import { PageTexts } from './PageTexts';

/** The window, again after every change of its size, and once zoomed out: Safari's bars may have changed meanwhile. */
const onResize = (onChange: () => void) => {
  addEventListener('resize', onChange);
  const stop = onZoom(onChange);
  return () => {
    removeEventListener('resize', onChange);
    stop();
  };
};
const windowSize = () => {
  const { w, h } = glass();
  return `${w}x${h}x${glassBars().bottom}`; // the bars may change and the glass not
};
function useWindow(): Size {
  const key = useSyncExternalStore(onResize, windowSize, () => '390x844');
  return useMemo(() => {
    const [w, h] = key.split('x').map(Number) as [number, number];
    return { w, h };
  }, [key]);
}

const at = ({ x, y, w, h }: Rect): CSSProperties => ({ left: x, top: y, width: w, height: h });

/** The strips beside a Page at `place` on its part of the screen, in the colours the store has for a Crop's ends and the Page's sides. */
const strips = (place: Rect, size: Size, bars?: [string, string], sides?: [string, string]) =>
  bars && sides ? stripsAt(place, size, { top: bars[0], bottom: bars[1], left: sides[0], right: sides[1] }) : [];
const stopStrips = (book: ScreenBook, stop: Stop, size: Size) =>
  strips(stopPlace(book, stop, size), size, book.bars[stop.page]?.[stop.part], book.sides[stop.page]);

const gradient = (strip: Strip) =>
  `linear-gradient(to ${strip.to}, ${fadeOf(strip)
    .map(([at, colour]) => `${colour} ${at * 100}%`)
    .join(', ')})`;

/** A Page's picture at `place` on its part of the screen, `strips` over it: as the curl's texture draws it. */
function PhonePage({ place, copy, blur, strips }: { place: Rect; copy?: string; blur: string; strips: Strip[] }) {
  return (
    <span className="phone-page" style={{ backgroundImage: `url(${blur})` }}>
      {copy && (
        <span
          className="phone-copy"
          style={{ marginLeft: place.x, marginTop: place.y, width: place.w, height: place.h }}
        >
          <Picture key={copy} source={copy} blur={blur} />
        </span>
      )}
      {strips.map((strip) => (
        <span key={strip.to} className="phone-strip" style={{ ...at(strip.r), background: gradient(strip) }} />
      ))}
    </span>
  );
}

/**
 * Safari's bars take the open Page's colours (globals.css `[data-bars]`), from the first frame of the Opening on, and go
 * back to the site's with the Page. With nothing `position: fixed` on the screen, Safari paints its top bar in the
 * root's background colour, on every frame of a transition too, and shows what the page paints below the window under its
 * bottom bar. A fixed element would give both bars its own colour, looked up once. Seen in Safari 27.0.
 */
function useBarColours([top, bottom]: [string, string] | [] = []) {
  useLayoutEffect(() => {
    if (top && bottom) showBars([top, bottom]); // or the last ones stay
  }, [top, bottom]);
  // Next keeps a Screen it hides, and runs its effects again when it shows it
  useLayoutEffect(() => {
    const root = document.documentElement;
    holdBars();
    // scrolled down by the status bar's height, the Page itself lies under it: above the page's top Safari shows only a colour
    const hold = () => {
      if (zoomed()) return;
      const { top } = glassBars(); // none once the phone is on its side
      root.toggleAttribute('data-glass', top > 0);
      if (Math.abs(scrollY - top) > 0.5) window.scrollTo({ top, behavior: 'instant' });
    };
    hold(); // the home screen may have been scrolled
    addEventListener('scroll', hold);
    addEventListener('resize', hold);
    const stop = onZoom(hold); // zoomed out again
    return () => {
      removeEventListener('scroll', hold);
      removeEventListener('resize', hold);
      stop();
      window.scrollTo({ top: 0, behavior: 'instant' }); // while `data-glass` still lets it
      delete root.dataset.glass;
      leaveBars();
    };
  }, []);
}

/** Where the Visitor is: a printed Page and which of its Crops, or past the last one the End card (`page` the count). */
type Position = { page: number; part: number };
const FIRST: Position = { page: 1, part: 0 };

/** The Pages shown (the curl's count) for a position: its own stop, or the next one where the phone skips that. */
const shownAt = ({ page, part }: Position, stops: Stop[]) => {
  const find = (at: (stop: Stop) => boolean) => stops.findIndex((stop, i) => i > 0 && at(stop));
  const own = find((s) => s.page === page && s.part >= part);
  const same = own < 0 ? stops.findLastIndex((s, i) => i > 0 && s.page === page) : own;
  const i = same < 0 ? find((s) => s.page > page) : same;
  return i < 0 ? stops.length : i;
};

/**
 * The Book on a phone (docs/plan.md "Book on a phone"): the Page over the whole screen, each upright in its Crop, and a
 * back button; nothing else. A swipe or a tap Turns; there is no Board, no closed Book and no Switch.
 */
export function PhoneBook({ book }: { book: ScreenBook }) {
  const t = useTranslations('Book');
  const locale = useLocale();
  const { routeLocale } = useLocaleSwitch();
  const reduce = useMedia(REDUCE);
  const screen = useWindow();
  const { spread, stops, lastBack, size } = useMemo(() => phoneView(book, screen), [book, screen]);
  const sideways = screen.w > screen.h;
  const covered = glassBars();
  const [veiled] = useState(shelfSeen); // a direct visit has no Opening to hide

  const [position, setPosition] = useState(FIRST);
  const [reset] = useState(() => () => setPosition(FIRST));
  // in render, as BookViewer: the Shelf puts a hidden Screen back at Page 1
  registerViewer(book.slug, reset);
  const shown = shownAt(position, stops);
  const open = openAt(shown, stops.length, spread);

  // going back, the Shelf shows this Book's Cover, also after a direct visit
  useEffect(() => rememberOpened(book.slug), [book.slug]);

  const curl = useRef<PageCurlHandle>(null);
  const curlLoaded = useCurlLoaded();
  const afterTransition = useAfterTransition();
  const started = useNextFrame();
  const [turning, setTurning] = useState(false);
  /** The curl made for the screen as it is held now has drawn: another one is made when the phone is turned. */
  const [drawn, setDrawn] = useState<boolean>();
  const ready = drawn === sideways;
  // Next keeps a Screen it hides, and disposes its curl
  useEffect(() => () => setDrawn(undefined), []);

  /** The Book for the curl, new only when the phone is turned: a new size moves its Pages in place. */
  const lay = useMemo(() => {
    const { stops } = phoneView(book, sideways ? { w: 2, h: 1 } : { w: 1, h: 2 });
    const full: Full = {
      place: (i, size) => stopPlace(book, stops[i]!, size),
      strips: (i, size) => stopStrips(book, stops[i]!, size),
    };
    return {
      full,
      // never the Cover's own picture: it is not shown (its place may hold the Page beside the End card, `phoneView`)
      pages: stops.map(({ page }) => (page ? book.pages[page]! : book.blurs[0]!)),
      blurs: stops.map(({ page }) => book.blurs[page]!),
    };
  }, [book, sideways]);

  const onPageChange = useCallback(
    (n: number) => {
      setDrawn(sideways);
      const stop = n >= stops.length ? undefined : stops[spread ? n - 1 : n];
      // in printed Pages, as BookViewer counts them: a window made larger shows that one
      rememberPage(book.slug, stop?.page ?? book.pages.length);
      setPosition((was) => {
        // where the phone was only turned round, the Page stays the printed one
        if (openAt(shownAt(was, stops), stops.length, spread).turned === openAt(n, stops.length, spread).turned)
          return was;
        return !stop ? { page: book.pages.length, part: 0 } : { page: stop.page, part: stop.part };
      });
    },
    [book, stops, spread, sideways],
  );

  const turn = (dir: 1 | -1) => (dir > 0 ? curl.current?.next() : curl.current?.prev());
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (!forBook(e)) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') turn(1);
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') turn(-1);
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // zoomed in, one finger moves the view (globals.css `[data-zoomed]`, #440)
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const view = window.visualViewport;
    const el = main.current!;
    const mark = () => {
      const { style } = el;
      el.toggleAttribute('data-zoomed', zoomed());
      // the back button stays where it is on the glass, and as large (globals.css `.phone-back`)
      style.setProperty('--view-x', `${zoomed() ? view!.pageLeft : 0}px`);
      style.setProperty('--view-y', `${zoomed() ? view!.pageTop - glassBars().top : 0}px`);
      style.setProperty('--view-scale', `${zoomed() ? 1 / view!.scale : 1}`);
    };
    mark();
    const stop = onZoom(mark);
    view?.addEventListener('scroll', mark);
    addEventListener('scroll', mark); // zoomed in, the page itself may move too
    return () => {
      stop();
      view?.removeEventListener('scroll', mark);
      removeEventListener('scroll', mark);
      el.removeAttribute('data-zoomed'); // Next keeps the Screen: the home screen keeps its pull to reload
    };
  }, []);

  // the Book opens and closes in a layer over the Screens (book-opens.ts)
  const router = useRouter();
  const still = () => main.current!.querySelector<HTMLElement>('.phone-still')!;
  const goBack = () => {
    void closeBook(book.slug, still(), () => router.push(`/${routeLocale}`));
  };
  const leave = useEffectEvent(goBack);
  useLayoutEffect(() => {
    const el = main.current!;
    if (!matchMedia(REDUCE).matches) bookShown(el, () => leave());
    return () => {
      delete el.querySelector<HTMLElement>('.phone-back')?.dataset.pressed; // Next keeps the Screen
    };
  }, []);

  // the End card's font and pictures, once the Page lies still (#392, #424)
  const { pastedown } = book.end;
  const lying = ready && afterTransition && !turning;
  useEffect(() => {
    if (!lying || open.end) return;
    let still = true;
    void loadEndCardFont().then((loaded) => loaded && still && showEndCardFont());
    return () => {
      still = false;
    };
  }, [lying, open.end]);
  // and the Cover the Page shrinks into: after a direct visit no Shelf has loaded it, and Safari would show its blur (#486)
  useEffect(() => {
    if (lying) void loadPicture(shelfCover(book.cover));
  }, [lying, book.cover]);
  const [endPictures, setEndPictures] = useState(false);
  if (lying && !endPictures) setEndPictures(true);

  const params = reduce ? REDUCED : undefined;
  const page = (i: number) => {
    const stop = stops[i]!;
    const place = stopPlace(book, stop, size);
    return (
      <PhonePage
        key={i}
        place={place}
        copy={phoneCopy(book.pages[stop.page]!, place)}
        blur={book.blurs[stop.page]!}
        strips={stopStrips(book, stop, size)}
      />
    );
  };
  // the Pastedown lies as a Page does: over the whole screen, or whole beside the endpaper's other half
  const endPlace = placeCrop(sideways ? { ...WHOLE, keep: spread ? 'left' : undefined } : MIDDLE, book.aspect, size);
  const endCard = (still: boolean) => (
    <EndCard
      {...book.end}
      key="end"
      still={still}
      hidden={!open.end}
      background={
        pastedown && (
          <PhonePage
            place={endPlace}
            copy={endPictures ? phoneCopy(pastedown.copies, endPlace) : undefined}
            blur={pastedown.blur}
            strips={strips(endPlace, size, pastedown.bars?.[0], pastedown.sides)}
          />
        )
      }
    />
  );
  // a Page with two Crops is read once, on its first
  const texts = stops.map(({ page }, i) => (i > 1 && stops[i - 1]!.page === page ? undefined : book.pageTexts[page]));
  const seen = open.end ? undefined : stops[open.right];
  useBarColours(seen ? book.bars[seen.page]?.[seen.part] : pastedown?.bars?.[0]);
  const left = open.seeThrough && lastBack !== undefined ? lastBack : open.left;
  /** The Pages this phone shows, in order. */
  const own = [...new Set(stops.slice(1).map((stop) => stop.page))];
  /** The counter: the Page among those the phone shows, with its part where it has two; sideways the Spread. */
  const where = () => {
    if (!seen) return t('endTitle');
    if (spread) return t('spread', { n: open.turned, m: Math.ceil((stops.length - 1) / 2) });
    const place = { n: own.indexOf(seen.page) + 1, m: own.length };
    return seen.parts > 1 ? t('pagePart', { ...place, part: seen.part + 1, parts: seen.parts }) : t('page', place);
  };
  return (
    <ScreenFade>
      <main
        ref={main}
        className="phone-screen"
        data-end={open.end || undefined}
        style={{ '--glass-top': `${covered.top}px`, '--glass-bottom': `${covered.bottom}px` } as CSSProperties}
      >
        <h1 className="sr-only" lang={book.language}>
          {book.title}
        </h1>
        <Opening slug={book.slug} layered>
          <div className="phone-still" aria-hidden inert style={turning ? { visibility: 'hidden' } : undefined}>
            {spread && left !== null && page(left)}
            {open.end ? endCard(true) : page(open.right)}
          </div>
        </Opening>
        {started && curlLoaded && (
          <PageCurl
            key={sideways ? 'sideways' : 'upright'}
            ref={curl}
            className="phone-view"
            pages={lay.pages}
            blurs={lay.blurs}
            full={lay.full}
            lastBack={lastBack}
            layout={spread ? 'spread' : 'single'}
            openAt={shown}
            params={params}
            onPageChange={onPageChange}
            onTurning={setTurning}
            onPull={rememberPulled}
            aspect={book.aspect}
            paused={!afterTransition}
            style={!afterTransition ? { visibility: 'hidden' } : undefined}
            end={endCard(false)}
          />
        )}
        {veiled && reduce && !afterTransition && covered.bottom > 0 && <div className="phone-veil" aria-hidden />}
        <Link
          href={`/${routeLocale}`}
          draggable={false}
          onPointerDown={() => !reduce && pressBack(book.slug, still())}
          onPointerUp={letGo}
          onPointerCancel={neverMind}
          onTouchStart={watchPinch}
          onTouchMove={watchPinch}
          onTouchEnd={liftBack}
          onContextMenu={(e) => e.preventDefault()} // a long press goes back too
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.currentTarget.dataset.pressed = ''; // until the Shelf is there
            if (reduce) return;
            e.preventDefault();
            goBack();
          }}
          className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'phone-back' })}
          aria-label={t('back')}
        >
          <ChevronLeftIcon aria-hidden />
        </Link>
        <PullHint
          lying={lying && !open.end}
          turning={turning}
          here={afterTransition}
          reduce={reduce}
          curl={curl}
          className="phone-hint"
        />
        <div className="phone-turns" lang={locale}>
          <Button variant="ghost" onClick={() => turn(-1)} disabled={!ready || open.turned === 1} focusableWhenDisabled>
            {t('prev')}
          </Button>
          <p aria-live="polite" className="sr-only">
            {where()}
          </p>
          <Button variant="ghost" onClick={() => turn(1)} disabled={!ready || open.end} focusableWhenDisabled>
            {t('next')}
          </Button>
        </div>
        <PageTexts texts={texts} open={open} lastBack={lastBack} language={book.language} />
      </main>
    </ScreenFade>
  );
}
