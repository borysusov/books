'use client';

import type { Box } from '@books/page-curl/frame';
import { useEffect, useEffectEvent, useState, type Ref, type RefObject } from 'react';
import { pastedownSource } from '../../../../end-card';
import { Opening } from '../../../../opening/Opening';
import { keepPictures, loadPicture } from '../../../../opening/picture-store';
import { shelfSeen } from '../../../../opening/position-memory';
import { ArrivingCover } from './ArrivingCover';
import { Face, switchPictures } from './Face';
import type { ScreenBook } from './screen-books';

/**
 * The Books as still pictures on the sides of the Switch's drum (use-drum.ts turns it), each at the Page it was left at.
 * The front one always lies under the canvas: the Opening lands on it, going back shrinks it, and it shows until the canvas
 * has drawn its Book.
 */
export function BookDrum({
  books,
  index,
  pagesShown,
  spread,
  box,
  measure,
  faces,
  turning,
  sheetTurns,
  liesStill,
  onPainted,
}: {
  books: ScreenBook[];
  /** The Book in front. */
  index: number;
  pagesShown: number[];
  spread: boolean;
  /** The Book's box, once `measure` has it: the drum's own. */
  box: Box | undefined;
  measure: Ref<HTMLDivElement>;
  faces: RefObject<(HTMLElement | null)[]>;
  turning: boolean;
  /** A Sheet is in flight: the still picture would show where it does not lie yet (#195). */
  sheetTurns: boolean;
  liesStill: boolean;
  /** The front picture is sharp, or cannot be. */
  onPainted: () => void;
}) {
  const facesReady = useSwitchPictures({ books, pagesShown, spread, box, liesStill });
  /** The Book that comes by the Opening. */
  const [opened] = useState(() => (shelfSeen() ? index : undefined));

  const painted = useEffectEvent(onPainted);
  const decodeFront = useEffectEvent(() =>
    Promise.allSettled(Array.from(faces.current[index]!.querySelectorAll('img'), (img) => img.decode())),
  );
  useEffect(() => {
    if (!box) return;
    let current = true;
    void decodeFront().then(() => current && painted());
    return () => {
      current = false;
    };
  }, [box]);

  return (
    <div ref={measure} className="book-drum" aria-hidden inert data-sheet-turns={(sheetTurns && !turning) || undefined}>
      {books.map((book, i) => {
        const front = i === index;
        const arrives = i === opened && !pagesShown[i] && !facesReady;
        const still = arrives ? (
          <ArrivingCover {...{ book, spread, box }} />
        ) : (
          box && (front || turning || facesReady) && <Face {...{ book, spread, box }} shown={pagesShown[i]!} />
        );
        return (
          <div
            key={book.slug}
            ref={(el) => {
              faces.current[i] = el;
            }}
            className="drum-face"
            data-front={front || undefined}
          >
            {/* the Shelf has no Cover by the other name, so no hidden one flies to it */}
            {still && <Opening slug={front ? book.slug : `${book.slug}-behind`}>{still}</Opening>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Loads every picture a Switch from here can show, whenever the Book comes to lie still. True once the first are in: the
 * other Books' faces are drawn then, so a Switch has nothing to load, decode or paint.
 */
function useSwitchPictures({
  books,
  pagesShown,
  spread,
  box,
  liesStill,
}: {
  books: ScreenBook[];
  pagesShown: number[];
  spread: boolean;
  box: Box | undefined;
  liesStill: boolean;
}) {
  const [ready, setReady] = useState(false);
  const load = useEffectEvent((box: Box) => {
    const pages = new Set(books.flatMap((book, i) => switchPictures(book, pagesShown[i]!, spread, box)));
    keepPictures(pages);
    const pastedowns = books.flatMap(({ end }) => (end.pastedown ? [pastedownSource(end.pastedown)] : []));
    return Promise.all([...pages, ...pastedowns].map(loadPicture));
  });
  useEffect(() => {
    if (!liesStill || !box) return;
    let current = true;
    void load(box).then(() => current && setReady(true));
    return () => {
      current = false;
    };
  }, [liesStill, box, spread]);
  return ready;
}
