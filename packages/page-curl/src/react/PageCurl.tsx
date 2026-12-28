'use client';

import {
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';
import type { BackBand } from '../core/book-drawing';
import { openAt as openFrame, pagesShown } from '../core/frame';
import { Viewer, type ViewerBook, type ViewerOptions } from '../core/viewer';

export type PageCurlHandle = {
  /** Turn at once, whatever is loaded: a Page whose picture is not in shows its blur. */
  next(): void;
  prev(): void;
  /** The right Page's lower corner lifts once by itself (`Viewer.lift`); false when it cannot now. */
  lift(): boolean;
};

/** A place in the Book: 0 is the Cover, the page count the End card, one more the Back cover. */
export type PagesShown = number;

/**
 * The Book (`ViewerBook`): another value of any of it but `blurs` opens it anew at `openAt`, in the same canvas. Nothing
 * of the Book before shows from then on, and the new one from `onReady` on.
 */
export type PageCurlProps = Omit<ViewerBook, 'layout'> & {
  layout?: ViewerBook['layout'];
  /** Where the Book opens. A new value, other than where the curl stands, makes it jump there with no animation. */
  openAt?: PagesShown;
  /** The Book given last is drawn: the host may show the canvas in place of its own picture. */
  onReady?(): void;
  /** The Book's place: told as a Book shows, just before `onReady`, then as each Turn is committed, not when it lands. */
  onPageChange?(shown: PagesShown): void;
  /** A Sheet is in flight, or all lie flat again (`ViewerOptions.onTurning`). */
  onTurning?(turning: boolean): void;
  /** A vertical drag: progress while dragging, then release (with velocity) or cancel. Without it, vertical drags do nothing. Given from the first render on, or never. */
  onVerticalDrag?: ViewerOptions['onVerticalDrag'];
  /** A drag takes hold of a Page. */
  onPull?(): void;
  /** The part of the screen a closed Book fills (`ViewerOptions.room`), or undefined: it keeps the open one's size. The first render's counts. */
  room?: ViewerOptions['room'];
  /** The host moves something over the Book, or hides it for a motion (`Viewer.setPaused`). */
  paused?: boolean;
  /** The Board's colour (the hard cover round the Pages), a CSS colour: the Cover's. */
  board?: string;
  /** Its colour right of the spine, the Back cover's; without one, `board`. */
  boardRight?: string;
  /** The band along the Cover's spine, which the Board takes at the spine (`Viewer.setBoard`). */
  spine?: { colour: string; width: number };
  /** The band printed on the Back cover (`Viewer.setBoard`); keep the same object between renders. */
  backBand?: BackBand;
  /** Shown after the last Page (the End card), on the inside of the back Board where there is one. */
  end?: ReactNode;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<PageCurlHandle>;
};

/**
 * The page-turn viewer as a client component, which may live on while its Books change. three.js lives only inside the
 * effect, and cleanup releases the renderer, textures and listeners, so Strict Mode's double mount is safe.
 * Load it with a dynamic import() in an effect, never next/dynamic (docs/plan.md "Pitfalls", App Router).
 */
export function PageCurl({
  pages,
  back,
  lastBack,
  blurs,
  aspect,
  coverAspect,
  backAspect,
  layout = 'single',
  full,
  reducedMotion = false,
  openAt = 0,
  onReady,
  onPageChange,
  onTurning,
  onVerticalDrag,
  onPull,
  room,
  paused = false,
  board,
  boardRight,
  spine,
  backBand,
  end,
  className,
  style,
  ref,
}: PageCurlProps) {
  const box = useRef<HTMLDivElement>(null);
  const endCard = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);

  const spread = layout === 'spread';
  /** The Sheets turned at `openAt`. */
  const opensAt = () => openFrame(openAt, pages.length, spread, !!back).turned;

  // what the viewer tells, handed to the props as they are then
  const ready = useEffectEvent(() => onReady?.());
  const pageChanged = useEffectEvent((turned: number) => onPageChange?.(pagesShown(turned, pages.length, spread)));
  const turningChanged = useEffectEvent((turning: boolean) => onTurning?.(turning));
  const pulled = useEffectEvent(() => onPull?.());
  const draggedVertically = useEffectEvent<NonNullable<typeof onVerticalDrag>>((drag) => onVerticalDrag?.(drag));

  const openBook = useEffectEvent(() => {
    const shape = { aspect, coverAspect, backAspect };
    viewer.current?.open({ pages, back, lastBack, blurs, ...shape, layout, full, reducedMotion }, opensAt());
  });
  const makeViewer = useEffectEvent(() => {
    viewer.current = new Viewer({
      container: box.current!,
      end: endCard.current!,
      room,
      onReady: () => ready(),
      onPageChange: (turned) => pageChanged(turned),
      onTurning: (turning) => turningChanged(turning),
      onPull: () => pulled(),
      onVerticalDrag: onVerticalDrag && ((drag) => draggedVertically(drag)),
    });
    viewer.current.setPaused(paused);
    openBook();
  });
  useEffect(() => {
    makeViewer();
    return () => {
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, []);

  // before paint: the canvas never shows the Book before over what the host now shows
  useLayoutEffect(
    () => openBook(),
    [pages, back, lastBack, aspect, coverAspect, backAspect, layout, full, reducedMotion],
  );
  useLayoutEffect(() => viewer.current?.setPaused(paused), [paused]);

  const jump = useEffectEvent(() => viewer.current?.goTo(opensAt()));
  useEffect(() => jump(), [openAt]);

  useEffect(() => viewer.current?.setBoard(board, boardRight, spine, backBand), [board, boardRight, spine, backBand]);

  useImperativeHandle(
    ref,
    () => ({
      next: () => viewer.current?.next(),
      prev: () => viewer.current?.prev(),
      lift: () => viewer.current?.lift() ?? false,
    }),
    [],
  );

  return (
    <div ref={box} className={className} style={{ position: 'relative', width: '100%', height: '100%', ...style }}>
      {/* the viewer lays it out and shows it */}
      <div ref={endCard} style={{ position: 'absolute', visibility: 'hidden' }}>
        {end}
      </div>
    </div>
  );
}
