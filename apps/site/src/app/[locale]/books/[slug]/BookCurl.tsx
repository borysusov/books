'use client';

import { openAt, type Box } from '@books/page-curl/frame';
import type { PageCurlHandle, VerticalDrag } from '@books/page-curl/react';
import { useMemo, type RefObject } from 'react';
import { pastedownUrl, roomOf } from '../../../../opening/face';
import { rememberPulled } from '../../../../opening/pulled';
import { PageCurl, useCurlLoaded, useOpeningMoves } from './curl';
import { EndCard } from './EndCard';
import { shapeOf, type ScreenBook } from './screen-books';
import { boardColours } from './tone';

/**
 * The canvas a Book Turns on, over its still picture: one for the screen's life, whichever Book it has. It is set up
 * while the Opening moves, or once the still picture is `painted` on a page load, and shows once it is `up`.
 */
export function BookCurl({
  curl,
  book,
  pagesShown,
  spread,
  box,
  reduce,
  painted,
  up,
  paused,
  ready,
  onReady,
  onPageChange,
  onTurning,
  onVerticalDrag,
}: {
  curl: RefObject<PageCurlHandle | null>;
  book: ScreenBook;
  pagesShown: number;
  spread: boolean;
  box: Box | undefined;
  reduce: boolean;
  painted: boolean;
  up: boolean;
  /** The drum turns under it, or the Opening is not over. */
  paused: boolean;
  /** The Opening is over (EndCard). */
  ready: boolean;
  /** `book` is drawn. */
  onReady: () => void;
  onPageChange: (pagesShown: number) => void;
  onTurning: (turning: boolean) => void;
  onVerticalDrag: (drag: VerticalDrag) => void;
}) {
  const loaded = useCurlLoaded();
  const moves = useOpeningMoves();
  const { pages, back, lastBack, end } = book;
  const blurs = useMemo(() => (book.back ? [...book.blurs, book.back.blur] : book.blurs), [book]);
  const board = boardColours(end);
  const atEnd = openAt(pagesShown, pages.length, spread, !!back).end;
  if (!loaded || !moves || !painted) return null;
  return (
    <PageCurl
      ref={curl}
      className="book-view"
      pages={pages}
      back={back?.copies}
      blurs={blurs}
      lastBack={lastBack}
      {...shapeOf(book)}
      backBand={back?.band}
      layout={spread ? 'spread' : 'single'}
      openAt={pagesShown}
      reducedMotion={reduce}
      onReady={onReady}
      onPageChange={onPageChange}
      onTurning={onTurning}
      onVerticalDrag={onVerticalDrag}
      onPull={rememberPulled}
      room={roomOf}
      board={board.left}
      boardRight={board.right}
      spine={end.spine}
      paused={paused}
      style={up ? undefined : { visibility: 'hidden' }}
      end={
        <EndCard
          hidden={!atEnd}
          ready={ready}
          copy={ready && box ? pastedownUrl(book, spread, box) : undefined}
          {...end}
        />
      }
    />
  );
}
