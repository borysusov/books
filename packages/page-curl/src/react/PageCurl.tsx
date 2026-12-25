'use client';

import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from 'react';
import { DEFAULTS, type Params } from '../core/config';
import { openAt as openFrame, pagesShown, type Rect } from '../core/frame';
import type { VerticalDrag } from '../core/gesture';
import type { PageSource } from '../core/textures';
import { Viewer, type BackBand, type EndPose, type Full } from '../core/viewer';

export type PageCurlHandle = {
  next(): void;
  prev(): void;
  /** The right Page's lower corner lifts once by itself (`Viewer.lift`); false when it cannot now. */
  lift(): boolean;
  /** Jump without animation to a number of Pages shown: 0 = the Cover, the page count = the End card, one more = the Back cover. */
  goTo(shown: number): void;
  /** How far a closed Book has grown to its place, 0 (the open one's size) to 1 (`still`). */
  grown(): number;
};

export type PageCurlProps = {
  /** Page images in order, Cover first: a URL, or the web copies (smallest first) to pick from for the device. */
  pages: PageSource[];
  /** The Back cover's image: with one, the Book closes on it after the End card (#425). */
  back?: PageSource;
  /**
   * The index of the Page that a Spread Book's last Sheet has on its back when the Pages leave that empty (#459); without
   * it the back shows the last Page through the paper.
   */
  lastBack?: number;
  /** A tiny copy of each Page, then of the Back cover: it stands in while the picture loads, or if it fails (#450). */
  blurs?: string[];
  layout?: Params['layout'];
  /** The Pages fill the container edge to edge, with no Board and no Cover (`Viewer.setFull`). The same object as long as `pages` is. */
  full?: Full;
  /**
   * The Pages shown to open at: 0 = the Cover, the page count = the End card, one more = the Back cover. When it changes to a position other than
   * the one last reported, the curl jumps there in place, with no animation; the pages, the layout or the params
   * changing (they reset the viewer) open it here again.
   */
  openAt?: number;
  /** Overrides of the tuned defaults. Pass a stable object (memoise it) to avoid re-applying. */
  params?: Partial<Params>;
  /** The Pages shown, counted when a Turn is committed (not when it lands): 0 = the Cover, the page count = the End card, one more = the Back cover. */
  onPageChange?(shown: number): void;
  /** A Sheet is in flight, or all lie flat again (`ViewerOptions.onTurning`). */
  onTurning?(turning: boolean): void;
  /** A vertical drag: progress while dragging, then release (with velocity) or cancel. Without it, vertical drags do nothing. */
  onVerticalDrag?(drag: VerticalDrag): void;
  /** A drag takes hold of a Page. */
  onPull?(): void;
  /** A Page's width / height, the original image's: pass it when the host draws the Book itself too (`fitPage`). */
  aspect?: number;
  /** The Cover's width / height, the original image's: the Cover keeps its own shape (`coverWidth`), as the host's. */
  coverAspect?: number;
  /** The Back cover's, by the same rule. */
  backAspect?: number;
  /** The part of the screen a closed Book fills (`ViewerOptions.room`), or undefined: it keeps the open one's size. A stable function. */
  room?(container: HTMLElement): Rect | undefined;
  /** The host's picture stands in for the Book, closed at the open one's size: once it goes, a closed Book grows to its place (`Viewer.setStill`). */
  still?: boolean;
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
  /** Shown after the last Page (the End card), on the inside of the back Board where there is one; placed once the first Page is drawn. */
  end?: ReactNode;
  /** `end` is drawn as it will stay: the back Board, which carries it, Turns only then (`Viewer.setEndReady`). */
  endReady?: boolean;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<PageCurlHandle>;
};

/** An opacity no eye sees, and yet drawn: Chrome skips a layer under half a step of 255. */
const HIDDEN = '0.002';

/**
 * The page-turn viewer as a client component. three.js lives only inside the effect, and cleanup
 * releases the renderer, textures and listeners, so Strict Mode's double mount is safe.
 * Load it with next/dynamic({ ssr: false }) from a client component.
 */
export function PageCurl({
  pages,
  back,
  lastBack,
  blurs,
  layout = 'single',
  full,
  openAt = 0,
  params,
  onPageChange,
  onTurning,
  onVerticalDrag,
  onPull,
  aspect,
  coverAspect,
  backAspect,
  room,
  still = false,
  paused = false,
  board,
  boardRight,
  spine,
  backBand,
  end,
  endReady = true,
  className,
  style,
  ref,
}: PageCurlProps) {
  const box = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const onChange = useRef(onPageChange);
  const onVertical = useRef(onVerticalDrag);
  const onTurn = useRef(onTurning);
  const onPulled = useRef(onPull);
  const start = useRef(openAt);
  const blurry = useRef(blurs);
  const pausedNow = useRef(paused);
  const roomOf = useRef(room);
  const standIn = useRef(still);
  // what the Sheets ↔ Pages conversion needs: the page count, whether a Sheet shows two Pages, and a back Board
  const book = useRef({ count: pages.length, spread: layout === 'spread', back: !!back });
  // how the end card lies, put on its element with no render: it changes on every frame of the back Board's Turn
  const endBox = useRef<HTMLDivElement>(null);
  const endPose = useRef<EndPose>({ transform: '', hidden: false });
  const moveEnd = () => {
    if (!endBox.current) return;
    const { transform, hidden } = endPose.current;
    // a layer of its own while it moves: drawn once, not anew at every size. Hidden, it keeps that layer, see-through but
    // drawn: Safari decodes the card's pictures only when it draws them, which was in the Turn that showed it (#425)
    const willChange = transform || hidden ? 'transform' : '';
    const opacity = hidden ? HIDDEN : '';
    Object.assign(endBox.current.style, { transform, willChange, opacity, pointerEvents: hidden ? 'none' : '' });
  };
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
    onPulled.current = onPull;
    start.current = openAt;
    blurry.current = blurs;
    pausedNow.current = paused;
    book.current = { count: pages.length, spread: layout === 'spread', back: !!back };
  }, [onPageChange, onVerticalDrag, onTurning, onPull, openAt, blurs, paused, pages.length, back, layout]);

  /** The Sheets turned at a number of Pages shown. */
  const sheets = (shown: number) => openFrame(shown, book.current.count, book.current.spread, book.current.back).turned;

  useEffect(() => {
    const getRoom = roomOf.current;
    const v = new Viewer({
      container: box.current!,
      params: { ...DEFAULTS },
      room: getRoom && ((el) => getRoom(el)),
      onLayout: setEndRect,
      onEndMove: (pose) => {
        endPose.current = pose;
        moveEnd();
      },
      onTurning: (on) => onTurn.current?.(on),
      onPull: () => onPulled.current?.(),
      onPageChange: (i) => {
        if (viewer.current !== v) return; // disposed while its pages loaded: a newer one reports
        setDrawn(true);
        const shown = pagesShown(i, book.current.count, book.current.spread);
        reported.current = shown;
        onChange.current?.(shown);
      },
    });
    viewer.current = v;
    if (standIn.current) v.setStill(true, 0);
    v.setPaused(pausedNow.current);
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
    viewer.current?.setFull(full);
    viewer.current?.setAspect(aspect, coverAspect, backAspect);
  }, [full, aspect, coverAspect, backAspect]);

  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    v.setParams(params, layout);
    v.goTo(sheets(start.current));
  }, [layout, params]);

  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    void v.setPages(pages, sheets(start.current), back, lastBack, blurry.current);
  }, [pages, back, lastBack, full, aspect, coverAspect, backAspect]);

  // before paint: the host's picture goes in this very commit
  useLayoutEffect(() => {
    if (standIn.current === still) return;
    standIn.current = still;
    viewer.current?.setStill(still);
  }, [still]);

  useLayoutEffect(() => viewer.current?.setPaused(paused), [paused]);

  // a new "open at": jump there in place, no remount and no animation, unless it is where the curl already stands
  // (the host passing back what it was told, perhaps mid-Turn); while the Pages load, they open there (#327)
  useEffect(() => {
    const v = viewer.current;
    if (!v) return;
    const at = sheets(openAt);
    if (reported.current !== null && sheets(reported.current) === at) return;
    v.goTo(at);
  }, [openAt]);

  useEffect(() => {
    if (board) viewer.current?.setBoard(board, boardRight, spine, backBand);
  }, [board, boardRight, spine, backBand]);

  useEffect(() => {
    viewer.current?.setEndReady(endReady);
  }, [endReady]);

  useImperativeHandle(
    ref,
    () => ({
      next: () => viewer.current?.next(),
      prev: () => viewer.current?.prev(),
      lift: () => viewer.current?.lift() ?? false,
      goTo: (shown) => viewer.current?.goTo(sheets(shown)),
      grown: () => viewer.current?.grown ?? 1,
    }),
    [],
  );

  return (
    <div ref={box} className={className} style={{ position: 'relative', width: '100%', height: '100%', ...style }}>
      {end && endRect && drawn && (
        <div
          ref={(el) => {
            endBox.current = el;
            moveEnd(); // the Book may have opened closed on its Back cover
          }}
          style={{
            position: 'absolute',
            zIndex: 0,
            transformOrigin: '0 0',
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
