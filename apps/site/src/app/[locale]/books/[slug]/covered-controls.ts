import { bookPlaces, type Box, type Rect } from '@books/page-curl/frame';
import { useLayoutEffect, type RefObject } from 'react';
import { boxOf, roomOf } from '../../../../opening/face';

/** The controls a large closed Book may cover, by their names in `data-large` (globals.css). */
const CONTROLS = {
  bar: '.book-bar > *',
  titles: '.book-titles',
  turns: '.book-turns',
  dots: '.book-dots',
};

/** Which controls the closed Book that `place` gives covers, or comes closer to than 4 px. */
function covered(stage: HTMLElement, place: (box: Box) => Rect): string {
  const screen = stage.closest('.book-screen');
  const el = stage.querySelector('.book-still, .book-closed');
  if (!screen || !el || !roomOf(el)) return '';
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

/**
 * A closed Book is large (#426): marks the controls it covers on `stage`, which fade (`data-large`). `closed`: the Book's
 * side that shows, null while it is open or the cube stands in for it.
 */
export function useCoveredControls(
  stage: RefObject<HTMLElement | null>,
  closed: 'front' | 'back' | null,
  shape: { aspect: number; coverAspect: number; backAspect?: number },
  spread: boolean,
) {
  const { aspect, coverAspect, backAspect } = shape;
  useLayoutEffect(() => {
    const el = stage.current;
    if (!closed || !el) return;
    const mark = () => {
      const place = (box: Box) => bookPlaces({ aspect, coverAspect, backAspect }, box, spread)[closed].large;
      el.setAttribute('data-large', covered(el, place));
    };
    mark();
    window.addEventListener('resize', mark);
    return () => {
      window.removeEventListener('resize', mark);
      el.removeAttribute('data-large');
    };
  }, [stage, closed, aspect, coverAspect, backAspect, spread]);
}
