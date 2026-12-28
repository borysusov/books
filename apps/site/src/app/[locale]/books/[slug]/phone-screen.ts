import { onZoom, zoomed } from '@books/page-curl/zoom';
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useSyncExternalStore, type RefObject } from 'react';
import { leaveBars, takeBars } from '../../../../opening/bar-colours';
import { bookLeaves } from '../../../../opening/book-opens';
import { watchEarlyTurns } from '../../../../opening/early-turns';
import { glass, glassBars, type Size } from '../../../../opening/safari-bars';

// What a phone's Book screen needs of the browser: the window's size, Safari's bars, and a zoom.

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
/** The screen a phone's Book has, bars included; upright 390×844 on the server. */
export function usePhoneSize(): Size {
  const key = useSyncExternalStore(onResize, windowSize, () => '390x844');
  return useMemo(() => {
    const [w, h] = key.split('x').map(Number) as [number, number];
    return { w, h };
  }, [key]);
}

/**
 * Safari's bars take the open Page's colours (phone-book.css `[data-bars]`), and the page lies under them, from the Opening
 * on; the Shelf gives them back once the Book lies there again. With nothing `position: fixed` on the screen, Safari paints
 * its top bar in the root's background colour where the page does not reach, and shows what the page paints below the
 * window under its bottom bar. A fixed element would give both bars its own colour, looked up once. Seen in Safari 27.0.
 */
export function useBarColours(colours: [top: string, bottom: string] | undefined) {
  const [top, bottom] = colours ?? [];
  useLayoutEffect(() => takeBars(top && bottom ? [top, bottom] : undefined), [top, bottom]); // or the last ones stay
  useLayoutEffect(
    () => () => {
      if (!bookLeaves()) leaveBars();
    },
    [],
  );
}

/** A tap or a swipe on the Page before the curl draws it: `turn` keeps it. */
export function useEarlyTurns(main: RefObject<HTMLElement | null>, turn: (dir: 1 | -1) => void) {
  const asked = useEffectEvent(turn);
  useEffect(() => watchEarlyTurns(main.current!, (dir) => asked(dir)), [main]);
}

/**
 * Zoomed in, one finger moves the view (globals.css `[data-zoomed]`, #440), and the back button stays where it is on the
 * glass, and as large (globals.css `.phone-back`).
 */
export function useZoomedView(main: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const view = window.visualViewport;
    const el = main.current!;
    const mark = () => {
      const { style } = el;
      el.toggleAttribute('data-zoomed', zoomed());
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
    };
  }, [main]);
}
