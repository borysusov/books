import { bookPlaces, type Box, type Rect } from '@books/page-curl/frame';
import { useEffectEvent, useLayoutEffect, type RefObject } from 'react';
import { boxOf, roomOf } from '../../../../opening/face';
import { useWindowEvent } from '../../../../use-window-event';
import { shapeOf, type ScreenBook } from './screen-books';

/** The controls a large closed Book may cover, by their names in `data-large` (book-screen.css). */
const CONTROLS = {
  bar: '.book-bar > *',
  titles: '.book-titles',
  turns: '.book-turns',
  dots: '.book-dots',
};

/** Which controls the closed Book that `place` gives covers, or comes closer to than 4 px. */
function covered(screen: HTMLElement, place: (box: Box) => Rect): string {
  const el = screen.querySelector('.book-drum');
  if (!el || !roomOf(el)) return '';
  const from = el.getBoundingClientRect();
  const { x, y, w, h } = place(boxOf(el));
  const [left, top] = [from.left + x - 4, from.top + y - 4];
  return Object.entries(CONTROLS)
    .filter(([, selector]) =>
      [...screen.querySelectorAll(selector)].some((control) => {
        const r = control.getBoundingClientRect();
        return r.left < left + w + 8 && r.right > left && r.top < top + h + 8 && r.bottom > top;
      }),
    )
    .map(([name]) => name)
    .join(' ');
}

/** Which side of a Book closed at `pagesShown` shows; undefined while it is open. */
export const closedSide = ({ pages }: ScreenBook, pagesShown: number) =>
  pagesShown === 0 ? 'front' : pagesShown > pages.length ? 'back' : undefined;

/**
 * A closed Book is large (#426): marks the controls it covers on the Book screen, which fade (`data-large`). The mark is
 * changed in place, never taken away between, or the controls would blink as one closed Book follows another.
 */
export function useCoveredControls(
  screen: RefObject<HTMLElement | null>,
  book: ScreenBook,
  pagesShown: number,
  spread: boolean,
) {
  const side = closedSide(book, pagesShown);
  const mark = () => {
    const large = side && covered(screen.current!, (box) => bookPlaces(shapeOf(book), box, spread)[side].large);
    if (large === undefined) screen.current!.removeAttribute('data-large');
    else screen.current!.setAttribute('data-large', large);
  };
  const onBook = useEffectEvent(mark);
  useLayoutEffect(() => onBook(), [book, side, spread]);
  useWindowEvent('resize', mark);
}
