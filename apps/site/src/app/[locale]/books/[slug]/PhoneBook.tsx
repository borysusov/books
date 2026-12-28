'use client';

import { MIDDLE, placeCrop, WHOLE } from '@books/page-curl/crop';
import { openAt } from '@books/page-curl/frame';
import type { Full, PageCurlHandle } from '@books/page-curl/react';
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
  type CSSProperties,
} from 'react';
import { useEndCardFontWhen } from '../../../../end-card';
import { useLocaleSwitch } from '../../../../i18n/LocaleProvider';
import { Opening, REDUCE, ScreenFade, shelfCover, useMedia } from '../../../../opening/Opening';
import { clickOnLift, watchPinch } from '../../../../opening/back-button';
import { bookShown, cancelPreparedClosing, closeBook, pressBack, releaseBack } from '../../../../opening/book-opens';
import {
  FIRST_PAGE,
  pagesShownAt,
  phoneCopy,
  phoneView,
  stopPlace,
  stopStrips,
  stripsBeside,
} from '../../../../opening/phone';
import { loadPicture } from '../../../../opening/picture-store';
import { registerViewer, rememberOpened, rememberPage, shelfSeen } from '../../../../opening/position-memory';
import { rememberPulled } from '../../../../opening/pulled';
import { glassBars } from '../../../../opening/safari-bars';
import { isPlainClick } from '../../../../plain-click';
import type { ScreenBook } from './screen-books';
import { PageCurl, REDUCED, useAfterTransition, useCurlLoaded, useNextFrame } from './curl';
import { EndCard } from './EndCard';
import { useTurnKeys } from './keys';
import { useBarColours, usePhoneSize, useZoomedView } from './phone-screen';
import { PhonePage } from './PhonePage';
import { PullHint } from './PullHint';
import { PageTexts } from './PageTexts';

/**
 * The Book on a phone (docs/plan.md "Book on a phone"): the Page over the whole screen, each upright in its Crop, and a
 * back button; nothing else. A swipe or a tap Turns; there is no Board, no closed Book and no Switch.
 */
export function PhoneBook({ book }: { book: ScreenBook }) {
  const t = useTranslations('Book');
  const locale = useLocale();
  const { routeLocale } = useLocaleSwitch();
  const reduce = useMedia(REDUCE);
  const screen = usePhoneSize();
  const { spread, stops, lastBack, size } = useMemo(() => phoneView(book, screen), [book, screen]);
  const sideways = screen.w > screen.h;
  const covered = glassBars();
  const [veiled] = useState(shelfSeen); // a direct visit has no Opening to hide

  const [position, setPosition] = useState(FIRST_PAGE);
  const [reset] = useState(() => () => setPosition(FIRST_PAGE));
  // in render, as BookViewer: the Shelf puts a hidden Screen back at Page 1
  registerViewer(book.slug, reset);
  const shown = pagesShownAt(position, stops);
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

  /** The Book for the curl. Only the phone's way round decides which Pages show, so any size of that shape does here: by the real one the curl would be made anew on every resize. */
  const curlBook = useMemo(() => {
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
        if (openAt(pagesShownAt(was, stops), stops.length, spread).turned === openAt(n, stops.length, spread).turned)
          return was;
        return !stop ? { page: book.pages.length, part: 0 } : { page: stop.page, part: stop.part };
      });
    },
    [book, stops, spread, sideways],
  );

  const turn = (dir: 1 | -1) => (dir > 0 ? curl.current?.next() : curl.current?.prev());
  useTurnKeys(turn);

  const main = useRef<HTMLElement>(null);
  useZoomedView(main);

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
  useEndCardFontWhen(lying && !open.end);
  // and the Cover the Page shrinks into: after a direct visit no Shelf has loaded it, and Safari would show its blur (#486)
  useEffect(() => {
    if (lying) void loadPicture(shelfCover(book.cover));
  }, [lying, book.cover]);
  const [endPictures, setEndPictures] = useState(false);
  if (lying && !endPictures) setEndPictures(true);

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
            strips={stripsBeside(endPlace, size, pastedown.bars?.[0], pastedown.sides)}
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
  const pagesHere = [...new Set(stops.slice(1).map((stop) => stop.page))];
  /** The counter: the Page among those the phone shows, with its part where it has two; sideways the Spread. */
  const spokenPlace = () => {
    if (!seen) return t('endTitle');
    if (spread) return t('spread', { n: open.turned, m: Math.ceil((stops.length - 1) / 2) });
    const place = { n: pagesHere.indexOf(seen.page) + 1, m: pagesHere.length };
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
            pages={curlBook.pages}
            blurs={curlBook.blurs}
            full={curlBook.full}
            lastBack={lastBack}
            layout={spread ? 'spread' : 'single'}
            openAt={shown}
            params={reduce ? REDUCED : undefined}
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
          onPointerUp={releaseBack}
          onPointerCancel={cancelPreparedClosing}
          onTouchStart={watchPinch}
          onTouchMove={watchPinch}
          onTouchEnd={clickOnLift}
          onContextMenu={(e) => e.preventDefault()} // a long press goes back too
          onClick={(e) => {
            if (!isPlainClick(e)) return;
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
            {spokenPlace()}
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
