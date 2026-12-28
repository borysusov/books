import { onZoom, zoomed } from '@books/page-curl/zoom';
import { useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type RefObject } from 'react';
import { fadeBars, holdBars, showBars } from '../../../../opening/bar-colours';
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
 * Safari's bars take the open Page's colours (globals.css `[data-bars]`), from the first frame of the Opening on, and go
 * back to the site's with the Page. With nothing `position: fixed` on the screen, Safari paints its top bar in the
 * root's background colour, on every frame of a transition too, and shows what the page paints below the window under its
 * bottom bar. A fixed element would give both bars its own colour, looked up once. Seen in Safari 27.0.
 */
export function useBarColours([top, bottom]: [string, string] | [] = []) {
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
      fadeBars(); // and the Shelf, once the Book lies there, takes them back (`shelfShown`)
    };
  }, []);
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
      el.removeAttribute('data-zoomed'); // Next keeps the Screen: the home screen keeps its pull to reload
    };
  }, [main]);
}
