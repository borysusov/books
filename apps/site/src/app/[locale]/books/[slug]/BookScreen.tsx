'use client';

import { bookPlaces, openAt, type Box } from '@books/page-curl/frame';
import type { PageCurlHandle } from '@books/page-curl/react';
import { onZoom, zoomed } from '@books/page-curl/zoom';
import { EditBar, useLatestText } from '@books/editor';
import { Button, buttonVariants, ChevronLeftIcon } from '@books/ui';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import {
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import { BookInfo } from '../../../../components/BookInfo';
import { LanguageSwitcher } from '../../../../components/LanguageSwitcher';
import { useLocaleSwitch } from '../../../../i18n/LocaleProvider';
import { ownerLocale } from '../../../../i18n/routing';
import { PHONE, REDUCE, ScreenFade, useMedia, WIDE } from '../../../../opening/Opening';
import { openedFromShelf, pageOf, rememberPage, shelfSeen } from '../../../../opening/position-memory';
import { BookCurl } from './BookCurl';
import { BookDrum } from './BookDrum';
import { BookTitles } from './BookTitles';
import { BookTurns } from './BookTurns';
import { closedSide, useCoveredControls } from './covered-controls';
import { useAfterOpening } from './curl';
import type { Side } from './drum';
import { useTurnKeys } from './keys';
import { PageTexts } from './PageTexts';
import { PhoneBook } from './PhoneBook';
import { PullHint } from './PullHint';
import { shapeOf, type ScreenBook } from './screen-books';
import { useSwitchKeysAndWheel } from './switch-input';
import { useTurns } from './turns';
import { useBox } from './use-box';
import { useSwitch } from './use-switch';

/**
 * The Book screen: top bar, Title rows, the Book, and the Book dots; in a small window the Title rows are for screen readers
 * only and the dots stand beside ‹ n / m › (globals.css, #437). A Switch (dots, ↑/↓, a vertical drag or wheel) moves to
 * another Book in place, on a drum that turns on a spring, and replaces the URL, so Back still returns to the home screen.
 *
 * A phone has a screen of its own (PhoneBook.tsx), except in Edit mode.
 *
 * `edit`: the edit Book screen, inside an `<Editor>`: the top bar is the edit bar (with the Owner's `email` and
 * `signOut`), the printed Title, Translated title and description are edited in place in the Site language, and every
 * link stays in Edit mode.
 */
export function BookScreen(props: ComponentProps<typeof FullBookScreen>) {
  const phone = useMedia(PHONE);
  if (phone && !props.edit) return <PhoneBook book={props.books[props.start]!} />;
  return <FullBookScreen {...props} />;
}

/**
 * What lies where the Book is, from the bottom: the drum with each Book's still picture, then the canvas its Pages Turn on.
 * The drum turns to another Book; as it lands the canvas gets that Book, and shows once it has drawn it.
 */
function FullBookScreen({
  books,
  start,
  edit,
}: {
  books: ScreenBook[];
  start: number;
  edit?: { email: string; signOut: () => Promise<void> };
}) {
  const locale = useLocale();
  const { routeLocale } = useLocaleSwitch();
  const reduce = useMedia(REDUCE);
  const spread = useMedia(WIDE); // every Book is a Spread on wide screens, one Page on narrow ones
  const zoomedIn = useSyncExternalStore(onZoom, zoomed, () => false);
  const screen = useRef<HTMLElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const { box, measure } = useBox();
  const [pagesShown, setPagesShown] = useState(() => books.map(({ slug }) => pageOf(slug)));

  /** The Switch goes to another Book. */
  const showBook = (i: number) => {
    const { slug, title } = books[i]!;
    nameScreen(`/${locale}${edit ? '/edit' : ''}/books/${slug}`, title);
    turns.forget();
  };
  /** Where each Book stands on the drum: a closed one fills the screen, as it does off it, an open one the Book's box. */
  const sides = (): Side[] =>
    books.map((book, i) => {
      const { w, h, room } = box!;
      const { x, y, w: width, h: height } = (closedSide(book, pagesShown[i]!) && room) || { x: 0, y: 0, w, h };
      return { x: x + width / 2, y: y + height / 2, h: height };
    });
  const drum = useSwitch({ count: books.length, start, height: box?.h ?? 1, sides, reduce, onGo: showBook });
  const { index, landed, turning } = drum;
  const book = books[index]!;
  const shown = pagesShown[index]!;

  const curl = useRef<PageCurlHandle>(null);
  const [painted, setPainted] = useState(shelfSeen);
  /** The Book the canvas has drawn last. */
  const [drawn, setDrawn] = useState<number>();
  /** A Sheet is in flight. */
  const [sheetTurns, setSheetTurns] = useState(false);
  const opening = !useAfterOpening();
  const up = drawn === landed && !turning && !opening;
  // after an Opening, always onto the Cover, the Cover Turns by itself (#161)
  const [opened] = useState(() => openedFromShelf(books[start]!.slug));
  const turns = useTurns(curl, up, opened ? 1 : 0);
  const { turn } = turns;
  const liesStill = up && !sheetTurns && !turns.waiting;
  /** The canvas has been up: what may not hold up the Opening loads from then on. */
  const [ready, setReady] = useState(false);
  if (up && !ready) setReady(true);

  useTurnKeys(turn);
  useSwitchKeysAndWheel({ main, up, step: drum.step, turn });
  /** A click where the canvas is hidden: the Book Turns as it would on the canvas. */
  const clickBook = (e: MouseEvent) => {
    if (up || e.target !== e.currentTarget || zoomed()) return; // else for the canvas, or a control
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const side = closedSide(book, shown);
    turn(side === 'front' || (!side && e.clientX > left + width / 2) ? 1 : -1);
  };

  useCoveredControls(screen, book, shown, spread);
  const open = openAt(shown, book.pages.length, spread, !!book.back);
  return (
    <ScreenFade>
      <main
        ref={screen}
        className="book-screen"
        data-edit={edit ? '' : undefined}
        data-zoomed={zoomedIn ? '' : undefined} // one finger or a wheel moves the view then (#440)
      >
        {/* the route's Site language: a link to the other one would rebuild every Screen (LocaleProvider) */}
        <TopBar book={book} home={`/${routeLocale}${edit ? '/edit' : ''}`} edit={edit} />
        <BookTitles book={book} edit={!!edit} />
        <div ref={main} className="book-main" data-switching={turning ? '' : undefined} onClick={clickBook}>
          <BookDrum
            {...{ books, index, pagesShown, spread, box, measure, turning, sheetTurns, liesStill }}
            faces={drum.faces}
            onPainted={() => setPainted(true)}
          />
          <BookCurl
            {...{ curl, spread, box, reduce, painted, up, ready }}
            book={books[landed]!}
            pagesShown={pagesShown[landed]!}
            paused={turning || opening}
            onReady={() => setDrawn(landed)}
            onPageChange={(n) => {
              rememberPage(books[landed]!.slug, n);
              setPagesShown((was) => was.with(landed, n));
            }}
            onTurning={setSheetTurns}
            onVerticalDrag={drum.drag}
          />
          {!edit && box && (
            <PullHint
              // of the Book that was opened: a Switch is no opening
              lying={liesStill && landed === start && shown > 0 && !open.end && !open.back}
              curl={curl}
              className="book-hint"
              style={hintPlace(book, box, spread)}
            />
          )}
          <BookTurns
            book={{ shown, pages: book.pages.length, hasBack: !!book.back }}
            spread={spread}
            known={!!box} // the server cannot know if one Page or a Spread shows
            turn={turn}
          />
          <PageTexts texts={book.pageTexts} open={open} lastBack={book.lastBack} language={book.language} />
          <BookDots books={books} index={index} onPick={drum.pick} />
        </div>
      </main>
    </ScreenFade>
  );
}

/** Next.js keeps its router in step with the URL. */
const nameScreen = (address: string, title: string) => {
  history.replaceState(null, '', address);
  document.title = title;
};

/** The open Book's right Page, which the pull hint's words are placed by (book-screen.css `.book-hint`). */
const hintPlace = (book: ScreenBook, box: Box, spread: boolean) => {
  const { x, y, w, h, pageW, board } = bookPlaces(shapeOf(book), box, spread).fit;
  return { left: x + w - pageW, top: y, width: pageW, height: h, '--board': `${board}px` } as CSSProperties;
};

/** Back to the Shelf (`home`), ⓘ and the language switcher; the edit bar in Edit mode. */
function TopBar({
  book,
  home,
  edit,
}: { book: ScreenBook; home: string } & Pick<ComponentProps<typeof FullBookScreen>, 'edit'>) {
  const t = useTranslations('Book');
  const back = (
    <Link
      href={home}
      className={buttonVariants({ variant: 'ghost', size: 'icon', className: 'no-underline' })}
      aria-label={t('back')}
    >
      <ChevronLeftIcon aria-hidden className="size-6" />
    </Link>
  );
  const end = (
    <>
      <BookInfo book={{ ...book, ...book.texts }} edit={!!edit} />
      <LanguageSwitcher />
    </>
  );
  if (edit)
    return (
      <EditBar email={edit.email} signOut={edit.signOut} back={back}>
        {end}
      </EditBar>
    );
  return (
    <header className="book-bar">
      {back}
      <div>{end}</div>
    </header>
  );
}

function BookDots({ books, index, onPick }: { books: ScreenBook[]; index: number; onPick: (i: number) => void }) {
  const t = useTranslations('Book');
  const content = ownerLocale(useLocale());
  // in Edit mode the dots speak each printed Title as the Owner last left it
  const latest = useLatestText();
  return (
    <nav className="book-dots" aria-label={t('books')}>
      {books.map((b, i) => (
        <Button
          key={b.slug}
          variant="ghost"
          size="icon"
          aria-label={latest({ slug: b.slug, field: 'title', locale: content }, b.title)}
          lang={b.language}
          aria-current={i === index}
          onClick={() => onPick(i)}
        >
          <span aria-hidden className="dot" />
        </Button>
      ))}
    </nav>
  );
}
