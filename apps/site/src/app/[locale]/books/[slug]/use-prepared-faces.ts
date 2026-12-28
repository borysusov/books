import type { Box } from '@books/page-curl/frame';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import { loadPastedown } from '../../../../end-card';
import { keepPictures, loadPicture } from '../../../../opening/picture-store';
import { shelfSeen } from '../../../../opening/position-memory';
import { switchPictures } from './Face';
import type { ScreenBook } from './screen-books';
import type { SwitchController } from './switch-controller';

/** How long the Book lies still before the cube's faces are drawn: past a Turn, which nothing may disturb, ms. */
const LIES_STILL_MS = 900;
/** The browser draws nothing at opacity 0, and would then in the middle of the turn: 1/255 is unseen, and it keeps what it drew. */
const UNSEEN = '0.004';
/** How long a face has to be painted in, ms: one by one, so a new drawing never holds up the page. */
const PAINT_MS = 100;

const frame = () => new Promise((done) => requestAnimationFrame(done));

/**
 * The cube's faces wait painted (globals.css `.cube-face`), so a Switch has nothing to load, decode or paint: once the
 * viewer has its Pages in and has lain still, every picture a Switch can show is loaded and decoded, then the faces are
 * drawn one by one. `prepared`: how many are drawn so far, and in which box.
 */
export function usePreparedFaces({
  books,
  shows,
  spread,
  main,
  bookBox,
  ctl,
  faces,
  faceOnScreen,
}: {
  books: ScreenBook[];
  /** The Pages shown Book `i` is left at. */
  shows: (i: number) => number;
  spread: boolean;
  main: RefObject<HTMLElement | null>;
  bookBox: () => Box;
  ctl: SwitchController;
  faces: RefObject<Map<number, HTMLElement>>;
  /** A face stands in for the viewer, as React last drew it: on a slow device well after `ctl` is done with the Switch. */
  faceOnScreen: RefObject<boolean>;
}) {
  const [prepared, setPrepared] = useState<{ box: Box; faces: number } | null>(null);

  /** Loads and decodes every picture a Switch from here can show, and gives the Book's box; none before it has one. */
  const loadPictures = useEffectEvent(async () => {
    const box = bookBox();
    if (!box.w || !box.h) return;
    const urls = new Set(books.flatMap((book, i) => switchPictures(book, shows(i), spread, box)));
    keepPictures(urls);
    for (const { end } of books) if (end.pastedown) void loadPastedown(end.pastedown);
    await Promise.all([...urls].map((url) => loadPicture(url)));
    return box;
  });

  /** `current` turns false once another preparing has taken over. */
  const prepare = useEffectEvent(async (current: () => boolean) => {
    const box = await loadPictures();
    if (!box) return;
    for (let n = 1; n <= books.length; n++) {
      while (faceOnScreen.current && current() && !ctl.switching) await frame();
      if (!current() || ctl.switching) return;
      setPrepared((was) => ({ box, faces: Math.max(n, was?.faces ?? 0) }));
      await frame();
      const face = ctl.switching || faceOnScreen.current ? undefined : faces.current.get(n - 1);
      if (face) face.style.opacity = UNSEEN;
      await new Promise((done) => setTimeout(done, PAINT_MS));
      if (face && !ctl.switching) face.style.opacity = '0';
    }
  });

  const run = useRef({ prepareSoon: () => {}, loadNow: () => {} });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loaded = false;
    run.current.loadNow = () => {
      if (!loaded && !shelfSeen()) void loadPictures();
      loaded = true;
    };
    run.current.prepareSoon = () => {
      clearTimeout(timer);
      const id = setTimeout(() => void prepare(() => timer === id), LIES_STILL_MS);
      timer = id;
    };
    // the faces are fitted in the Book's box: again in a new one
    let first = true;
    const resize = new ResizeObserver(() => {
      if (!first) run.current.prepareSoon();
      first = false;
    });
    if (main.current) resize.observe(main.current);
    return () => {
      resize.disconnect();
      clearTimeout(timer);
      timer = undefined;
    };
  }, [main]);

  return {
    prepared,
    /** Prepares once the Book has lain still from now on. */
    prepareSoon: useCallback(() => run.current.prepareSoon(), []),
    /** Loads the pictures at once, the first time: on a page load no Opening runs that it could slow (#425). */
    loadNow: useCallback(() => run.current.loadNow(), []),
  };
}
