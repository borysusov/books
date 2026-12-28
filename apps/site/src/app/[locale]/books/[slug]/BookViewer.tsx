'use client';

import { openAt, type Box } from '@books/page-curl/frame';
import type { PageCurlHandle, VerticalDrag } from '@books/page-curl/react';
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useEndCardFontWhen } from '../../../../end-card';
import { roomOf } from '../../../../opening/face';
import { REDUCE, useMedia, WIDE } from '../../../../opening/Opening';
import {
  hasPage,
  pageOf,
  registerViewer,
  rememberPage,
  shelfSeen,
  takeOpening,
} from '../../../../opening/position-memory';
import { rememberPulled } from '../../../../opening/pulled';
import { BookStill, ClosedBook } from './BookStill';
import { BookTurns, type CounterBook } from './BookTurns';
import { useCoveredControls } from './covered-controls';
import { PageCurl, REDUCED, useAfterTransition, useCurlLoaded, useNextFrame } from './curl';
import { useEndCardReady } from './end-card-ready';
import { EndCard } from './EndCard';
import { placeHint } from './hint-place';
import { useTurnKeys } from './keys';
import { PageTexts } from './PageTexts';
import { usePendingTurn, type PendingTurn } from './pending-turn';
import { PullHint } from './PullHint';
import type { ScreenBook } from './screen-books';
import { boardColours } from './tone';

type Props = {
  book: ScreenBook;
  /** Hides the Book (canvas and End card) while the Switch's cube stands in for it. */
  switching: boolean;
  /**
   * The controls that stay faded under a closed Book while the cube stands in: a viewer that comes up meanwhile has them so
   * from its first drawing, or they would show and fade away again.
   */
  coveredControls?: string;
  /** While the cube stands in: the Book the screen is on, for the counter. The viewer changes Book only once the cube settles (#220). */
  counterBook?: CounterBook;
  /** Called whenever the viewer reports its Page, the first time once the Book's pages are in. */
  onReady(): void;
  /** A vertical drag on the Book (the Switch); the axis locks at the drag threshold. */
  onVerticalDrag(drag: VerticalDrag): void;
  /** The Turn asked for before this viewer was up: it makes it. */
  pending: PendingTurn;
  /** A Sheet starts to move. */
  onTurn(): void;
  /** The Book in `box` at its remembered position, as a still image (BookStill). */
  face(box: Box): ReactNode;
};

/** The Book with its ‹ › Turn buttons and "n / m" counter; arrow keys and PageUp/PageDown Turn too. */
export function BookViewer({
  book,
  switching,
  coveredControls,
  counterBook,
  onReady,
  onVerticalDrag,
  pending,
  onTurn,
  face,
}: Props) {
  const { slug, cover, aspect, pages, blurs, back, lastBack, end } = book;
  const spread = useMedia(WIDE); // every Book is a Spread on wide screens, one Page on phones
  const reduce = useMedia(REDUCE);
  const curl = useRef<PageCurlHandle>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [pagesShown, setPagesShown] = useState(() => pageOf(slug));
  /** The curl has its Pages in and shows them. */
  const [ready, setReady] = useState(false);
  /** A Sheet is in flight. */
  const [turning, setTurning] = useState(false);
  const afterTransition = useAfterTransition();
  const started = useNextFrame();
  const curlLoaded = useCurlLoaded();
  // on a page load the still image is painted sharp before the curl's set-up, a long task the picture would wait for
  const [painted, setPainted] = useState(() => switching || shelfSeen());

  // back to the Cover: the curl jumps there in place when its "open at" changes (#327)
  const [reset] = useState(() => () => setPagesShown(0));
  // in render, not an effect: a hidden Screen's effects are torn down, and it is a hidden one the Shelf must reach
  registerViewer(slug, reset);
  // Next shows a Screen it kept hidden as it was, but the Book may have moved since on another one (a Switch to it
  // from another Book's Screen): before paint, catch up with the remembered position
  const catchUp = useEffectEvent(() => {
    const n = pageOf(slug);
    if (n !== pagesShown) setPagesShown(n);
  });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the remembered position is outside React; before paint
  useLayoutEffect(() => catchUp(), []);

  const open = openAt(pagesShown, pages.length, spread, !!back);
  const lying = ready && afterTransition && !switching && !turning && pagesShown > 0;
  const reading = lying && !open.end;
  useEndCardFontWhen(reading);
  const readsOn = ready && !open.end && pagesShown > 2 && pagesShown <= pages.length; // from the second Turn
  const endCard = useEndCardReady(end.pastedown, { unseen: lying || readsOn, seen: open.end });

  const shape = { aspect, coverAspect: cover.w / cover.h, backAspect: back?.aspect };
  const closedSide = pagesShown === 0 ? 'front' : pagesShown > pages.length ? 'back' : null;
  useCoveredControls(stage, switching ? null : closedSide, shape, spread);
  const [coveredAtFirst] = useState(coveredControls); // `useCoveredControls` writes it on the element from then on

  // After an Opening (always onto the Cover, #195) the Cover Turns once by itself (#161): as the Opening ends, or as soon
  // as the curl has its Pages in
  const coverToTurn = useRef(false);
  /** The Pages shown the curl last reported; -1 before its Pages are in. */
  const reported = useRef(-1);
  const turnCover = useCallback(() => {
    if (!coverToTurn.current || reported.current !== 0) return;
    coverToTurn.current = false;
    curl.current?.next();
  }, []);
  const onOpened = useEffectEvent(() => {
    if (!takeOpening()) return;
    coverToTurn.current = pagesShown === 0;
    turnCover();
  });
  useEffect(() => {
    if (afterTransition) onOpened();
  }, [afterTransition]);

  const onPageChange = useCallback(
    (n: number) => {
      rememberPage(slug, n);
      setPagesShown(n);
      setReady(true);
      onReady();
      reported.current = n;
      turnCover();
      coverToTurn.current = false; // the curl came up on another Page: no Cover to Turn
    },
    [slug, onReady, turnCover],
  );
  const onTurning = useCallback(
    (on: boolean) => {
      setTurning(on);
      if (on) onTurn();
    },
    [onTurn],
  );

  usePendingTurn(pending, curl, ready && !switching);
  const turn = (dir: 1 | -1) => {
    if (switching) pending.request(dir);
    else if (dir > 0) curl.current?.next();
    else curl.current?.prev();
  };
  useTurnKeys(turn);

  const board = boardColours(end);
  const curlHidden = switching || !afterTransition;
  // it would show through where no Sheet in flight lies yet (#195)
  const stillHidden = switching || turning;
  return (
    <div ref={stage} className="book-stage" data-large={coveredAtFirst}>
      {/* On the Cover after the Shelf, the Shelf's own Cover copy: the Opening waits for no download. Anywhere else
          (a direct visit loads no Cover copy but the curl's) the still image of the open Page. */}
      {shelfSeen() && pagesShown === 0 ? (
        <ClosedBook slug={slug} cover={cover} spine={end.spine} aspect={aspect} spread={spread} hidden={stillHidden} />
      ) : (
        <BookStill slug={slug} face={face} hidden={stillHidden} painted={painted} onPainted={() => setPainted(true)} />
      )}
      {started && curlLoaded && painted && (
        <PageCurl
          ref={curl}
          className="book-view"
          pages={pages}
          back={back?.copies}
          blurs={back ? [...blurs, back.blur] : blurs}
          lastBack={lastBack}
          {...shape}
          backBand={back?.band}
          layout={spread ? 'spread' : 'single'}
          openAt={pagesShown}
          params={reduce ? REDUCED : undefined}
          onPageChange={onPageChange}
          onTurning={onTurning}
          onVerticalDrag={onVerticalDrag}
          onPull={rememberPulled}
          room={roomOf}
          board={board.left}
          boardRight={board.right}
          spine={end.spine}
          paused={curlHidden}
          style={curlHidden ? { visibility: 'hidden' } : undefined}
          endReady={endCard.ready}
          end={<EndCard hidden={!open.end} drawn={endCard.drawn} {...end} />}
        />
      )}
      {!end.edit && (
        <PullHint
          lying={reading && !open.back}
          turning={turning}
          here={afterTransition}
          switching={switching}
          reduce={reduce}
          curl={curl}
          className="book-hint"
          place={(words) => placeHint(words, aspect, spread)}
        />
      )}
      <BookTurns
        book={counterBook ?? { shown: pagesShown, pages: pages.length, hasBack: !!back }}
        spread={spread}
        // from the first frame on a remembered position, under its still image (the Opening, #157)
        known={ready || hasPage(slug) || !!counterBook}
        enabled={switching || ready}
        turn={turn}
      />
      {/* none while the cube turns: the viewer still has the Book it leaves */}
      {!switching && <PageTexts texts={book.pageTexts} open={open} lastBack={lastBack} language={book.language} />}
    </div>
  );
}
