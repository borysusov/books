'use client';

import { useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { DEFAULTS, type Params } from '../core/config';
import type { VerticalDrag } from '../core/gesture';
import type { PageSource } from '../core/textures';
import { Viewer, type Rect } from '../core/viewer';

export type PageCurlHandle = {
  next(): void;
  prev(): void;
  /** Jump without animation: 0 = Cover showing, pages.length (single) = end reached. */
  goTo(index: number): void;
};

export type PageCurlProps = {
  /** Page images in order, Cover first: a URL, or the web copies (smallest first) to pick from for the device. */
  pages: PageSource[];
  layout?: Params['layout'];
  /** Sheets turned to open at; applied whenever the pages, the layout or the params change (they reset the viewer). */
  index?: number;
  /** Overrides of the tuned defaults. Pass a stable object (memoise it) to avoid re-applying. */
  params?: Partial<Params>;
  /** Number of Sheets turned, counted when a Turn is committed (not when it lands); equals the Sheet count when the end is reached. */
  onPageChange?(index: number): void;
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
  index = 0,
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
  const start = useRef(index);
  const hasVertical = !!onVerticalDrag;
  const [endRect, setEndRect] = useState<Rect | null>(null);
  // the canvas is blank (transparent) until the first Page is drawn; the first report comes once it is (#68)
  const [drawn, setDrawn] = useState(false);

  // before the effects below, so a layout change and its new index arrive together
  useEffect(() => {
    onChange.current = onPageChange;
    onVertical.current = onVerticalDrag;
    onTurn.current = onTurning;
    start.current = index;
  }, [onPageChange, onVerticalDrag, onTurning, index]);

  useEffect(() => {
    const v = new Viewer({
      container: box.current!,
      params: { ...DEFAULTS },
      onLayout: setEndRect,
      onTurning: (on) => onTurn.current?.(on),
      onPageChange: (i) => {
        if (viewer.current !== v) return; // disposed while its pages loaded: a newer one reports
        setDrawn(true);
        onChange.current?.(i);
      },
    });
    viewer.current = v;
    return () => {
      v.dispose();
      viewer.current = null;
      // a hidden <Activity> (Next keeps a Screen it left) keeps the state: the next viewer starts blank again
      setDrawn(false);
    };
  }, []);

  useEffect(() => {
    const v = viewer.current;
    if (v) v.ctrl.onVertical = hasVertical ? (d) => onVertical.current?.(d) : undefined;
  }, [hasVertical]);

  // before the first layout, which builds the Sheets' geometry to the Page's shape: not twice on a mount (#254)
  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    v.aspect = aspect;
    v.coverAspect = coverAspect;
  }, [aspect, coverAspect]);

  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    Object.assign(v.params, params, { layout });
    v.update('layout');
    v.goTo(start.current);
  }, [layout, params]);

  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    void v.setPages(pages, start.current);
  }, [pages, aspect, coverAspect]);

  useEffect(() => {
    if (board) viewer.current?.setBoard(board, spine);
  }, [board, spine]);

  useImperativeHandle(
    ref,
    () => ({
      next: () => viewer.current?.next(),
      prev: () => viewer.current?.prev(),
      goTo: (i) => viewer.current?.goTo(i),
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
