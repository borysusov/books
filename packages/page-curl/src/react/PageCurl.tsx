'use client';

import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { DEFAULTS, type Params } from '../core/config';
import { openAt as openFrame, pagesShown } from '../core/frame';
import type { VerticalDrag } from '../core/gesture';
import type { PageSource } from '../core/textures';
import { Viewer, type Rect } from '../core/viewer';

export type PageCurlHandle = {
  next(): void;
  prev(): void;
  /** Jump without animation to a number of Pages shown: 0 = the Cover, the page count = the End card. */
  goTo(shown: number): void;
};

export type PageCurlProps = {
  /** Page images in order, Cover first: a URL, or the web copies (smallest first) to pick from for the device. */
  pages: PageSource[];
  layout?: Params['layout'];
  /**
   * The Pages shown to open at: 0 = the Cover, the page count = the End card. When it changes to a position other than
   * the one last reported, the curl jumps there in place, with no animation; the pages, the layout or the params
   * changing (they reset the viewer) open it here again.
   */
  openAt?: number;
  /** Overrides of the tuned defaults. Pass a stable object (memoise it) to avoid re-applying. */
  params?: Partial<Params>;
  /** The Pages shown, counted when a Turn is committed (not when it lands): 0 = the Cover, the page count = the End card. */
  onPageChange?(shown: number): void;
  /** A Sheet is in flight, or all lie flat again (`ViewerOptions.onTurning`). */
  onTurning?(turning: boolean): void;
  /** A vertical drag: progress while dragging, then release (with velocity) or cancel. Without it, vertical drags do nothing. */
  onVerticalDrag?(drag: VerticalDrag): void;
  /** A Page's width / height, the original image's: pass it when the host draws the Book itself too (`fitPage`). */
  aspect?: number;
  /** The Cover's width / height, the original image's: the Cover keeps its own shape (`coverWidth`), as the host's. */
  coverAspect?: number;
  /** The Board's colour (the hard cover round the Pages), a CSS colour. */
  board?: string;
  /** The band along the Cover's spine, which the Board takes at the spine (`Viewer.setBoard`). */
  spine?: { colour: string; width: number };
  /** Shown under the last Sheet once everything is turned (the End card); placed once the first Page is drawn. */
  end?: ReactNode;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<PageCurlHandle>;
};

/**
 * The page-turn viewer as a client component. three.js lives only inside the effect, and cleanup
 * releases the renderer, textures and listeners, so Strict Mode's double mount is safe.
 * Load it with next/dynamic({ ssr: false }) from a client component.
 */
export function PageCurl({
  pages,
  layout = 'single',
  openAt = 0,
  params,
  onPageChange,
  onTurning,
  onVerticalDrag,
  aspect,
  coverAspect,
  board,
  spine,
  end,
  className,
  style,
  ref,
}: PageCurlProps) {
  const box = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const onChange = useRef(onPageChange);
  const onVertical = useRef(onVerticalDrag);
  const onTurn = useRef(onTurning);
  const start = useRef(openAt);
  // what the Sheets ↔ Pages conversion needs: the page count, and whether a Sheet shows two Pages
  const book = useRef({ count: pages.length, spread: layout === 'spread' });
  // the Pages shown the viewer last reported; null before its first report
  const reported = useRef<number | null>(null);
  const hasVertical = !!onVerticalDrag;
  const [endRect, setEndRect] = useState<Rect | null>(null);
  // the canvas is blank (transparent) until the first Page is drawn; the first report comes once it is (#68)
  const [drawn, setDrawn] = useState(false);

  // before the effects below, so a layout change and its new position arrive together
  useEffect(() => {
    onChange.current = onPageChange;
    onVertical.current = onVerticalDrag;
    onTurn.current = onTurning;
    start.current = openAt;
    book.current = { count: pages.length, spread: layout === 'spread' };
  }, [onPageChange, onVerticalDrag, onTurning, openAt, pages.length, layout]);

  /** The Sheets turned at a number of Pages shown. */
  const sheets = (shown: number) => openFrame(shown, book.current.count, book.current.spread).turned;

  useEffect(() => {
    const v = new Viewer({
      container: box.current!,
      params: { ...DEFAULTS },
      onLayout: setEndRect,
      onTurning: (on) => onTurn.current?.(on),
      onPageChange: (i) => {
        if (viewer.current !== v) return; // disposed while its pages loaded: a newer one reports
        setDrawn(true);
        const shown = pagesShown(i, book.current.count, book.current.spread);
        reported.current = shown;
        onChange.current?.(shown);
      },
    });
    viewer.current = v;
    return () => {
      v.dispose();
      viewer.current = null;
      reported.current = null;
      // a hidden <Activity> (Next keeps a Screen it left) keeps the state: the next viewer starts blank again
      setDrawn(false);
    };
  }, []);

  useEffect(() => {
    const v = viewer.current;
    v?.setVerticalDrag(hasVertical ? (d) => onVertical.current?.(d) : undefined);
  }, [hasVertical]);

  // before the first layout, which builds the Sheets' geometry to the Page's shape: not twice on a mount (#254)
  useEffect(() => {
    viewer.current?.setAspect(aspect, coverAspect);
  }, [aspect, coverAspect]);

  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    v.setParams(params, layout);
    v.goTo(sheets(start.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sheets` reads refs
  }, [layout, params]);

  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    void v.setPages(pages, sheets(start.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sheets` reads refs
  }, [pages, aspect, coverAspect]);

  // a new "open at": jump there in place, no remount and no animation, unless it is where the curl already stands
  // (the host passing back what it was told, perhaps mid-Turn); while the Pages load, they open there (#327)
  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    const at = sheets(openAt);
    if (reported.current !== null && sheets(reported.current) === at) return;
    v.goTo(at);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `sheets` reads refs
  }, [openAt]);

  useEffect(() => {
    if (board) viewer.current?.setBoard(board, spine);
  }, [board, spine]);

  useImperativeHandle(
    ref,
    () => ({
      next: () => viewer.current?.next(),
      prev: () => viewer.current?.prev(),
      goTo: (shown) => viewer.current?.goTo(sheets(shown)),
    }),
    [],
  );

  return (
    <div ref={box} className={className} style={{ position: 'relative', width: '100%', height: '100%', ...style }}>
      {end && endRect && drawn && (
        <div
          style={{
            position: 'absolute',
            zIndex: 0,
            left: endRect.x,
            top: endRect.y,
            width: endRect.w,
            height: endRect.h,
          }}
        >
          {end}
        </div>
      )}
    </div>
  );
}
