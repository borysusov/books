'use client';

import { DEFAULTS } from '@books/page-curl/config';
import { bookPlaces, fillsPage, openAt, type Box, type ClosedPlace } from '@books/page-curl/frame';
import { pickForDevice } from '@books/page-curl/pick';
import { useId, type CSSProperties, type ReactNode } from 'react';
import { copyUrl } from '../../../../opening/face';
import { CoverPicture, Linen } from '../../../../opening/Opening';
import { Picture } from '../../../../opening/Picture';
import { EndCard } from './EndCard';
import { shapeOf, type ScreenBook } from './screen-books';
import { boardColours } from './tone';

/** A linear-light value (0–1) as an sRGB channel (0–255). */
const srgb = (v: number) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));

/**
 * A Page seen through its Sheet, mirrored, as the curl's shader draws it: `mix(page, white, backWhite) × (1 − backShade)`
 * in linear light, here by an SVG filter, which computes in linear light too (an sRGB opacity did not match, #188).
 * Round a Page that does not fill its half, the shader's white through the same mix: `1 − backShade`. The filter's id
 * is its own, as each Book has a face.
 */
function SeeThrough({ children }: { children: ReactNode }) {
  const id = useId();
  const { backWhite: white, backShade: shade } = DEFAULTS;
  const fn = { type: 'linear', slope: (1 - white) * (1 - shade), intercept: white * (1 - shade) } as const;
  const paper = srgb(1 - shade);
  return (
    <div
      className="see-through"
      style={{ background: `rgb(${paper} ${paper} ${paper})`, '--see-through': `url(#${id})` } as CSSProperties}
    >
      <svg aria-hidden width="0" height="0" className="absolute">
        <filter id={id} colorInterpolationFilters="linearRGB">
          <feComponentTransfer>
            <feFuncR {...fn} />
            <feFuncG {...fn} />
            <feFuncB {...fn} />
          </feComponentTransfer>
        </filter>
      </svg>
      {children}
    </div>
  );
}

/** The linen on the Board's band, `width` px either side of the spine: its tile starts at the spine, as the curl's (#423). */
function BoardLinen({ spine, width }: { spine: number; width: number }) {
  const left = Math.max(0, spine - width);
  return <span className="linen" style={{ left, width: spine + width - left, backgroundPositionX: spine - left }} />;
}

/** The Back cover's web copy the curl loads: the closed Book's, which is large (#426). */
const backUrl = (aspect: number, back: NonNullable<ScreenBook['back']>, spread: boolean, box: Box) => {
  const { large } = bookPlaces({ aspect, backAspect: back.aspect }, box, spread).back;
  return pickForDevice(back.copies, Math.max(large.w, large.h)).url;
};

/** What lies open with `shown` Pages of a Book shown: beside the End card the endpaper's left half, where the Book has it (#459). */
const leaves = (book: ScreenBook, shown: number, spread: boolean) => {
  const open = openAt(shown, book.pages.length, spread, !!book.back);
  return open.seeThrough && book.lastBack !== undefined ? { ...open, left: book.lastBack, seeThrough: false } : open;
};

/**
 * A still picture of a Book with `shown` Pages shown (0: the Cover, one past the End card: the Back cover), placed in `box`
 * as the curl places it: its root is the Board's outline. `shelfCover`: the Cover in the copy the Shelf has.
 */
export function Face({
  book,
  shown,
  spread,
  box,
  shelfCover,
}: {
  book: ScreenBook;
  shown: number;
  spread: boolean;
  box: Box;
  shelfCover?: boolean;
}) {
  const { left, right, seeThrough, back } = leaves(book, shown, spread);
  const places = bookPlaces(shapeOf(book), box, spread);
  const { w, h, x, y, board, pageW } = places.fit;
  // the Cover: as tall as the Board's outline, the whole image across from the spine (#198), never short of the Board (#295)
  const coverW = places.front.small.w;
  // a closed Book is large (#426)
  const standing = ({ large: { x: left, y: top, w: width, h: height } }: ClosedPlace) =>
    ({ position: 'absolute', left, top, width, height }) as const;
  if (back && book.back) {
    // closed on its Back cover: the back Board, left of the spine as the Cover is right of it (#425)
    const { blur, band } = book.back;
    return (
      <span className="face-cover" data-back={band?.side ?? 'plain'} style={standing(places.back)}>
        <Picture key={`${book.slug}/back`} source={backUrl(book.aspect, book.back, spread, box)} blur={blur} />
        {band && <span className="linen" style={{ width: `${band.width * 100}%` }} />}
      </span>
    );
  }
  if (right === 0 && shelfCover)
    return (
      <span className="book-closed" style={standing(places.front)}>
        <CoverPicture cover={book.cover} spine={book.end.spine} />
      </span>
    );
  if (right === 0)
    return (
      <span className="face-cover" style={standing(places.front)}>
        <Picture key={`${book.slug}/0`} source={copyUrl(book, 0, spread, box)} blur={book.blurs[0]!} />
        <Linen spine={book.end.spine} />
      </span>
    );
  // a Page as the curl's texture draws it; the Cover keeps its CSS "cover"
  const fill = (i: number) => {
    const v = book.pages[i]![0]!;
    return i > 0 && v.w && fillsPage(v.w / v.h, pageW / h) ? 'fill' : undefined;
  };
  const page = (i: number) =>
    i < book.pages.length ? (
      // the exact URL the curl loads, so a prefetched or already seen Page comes from the cache
      <Picture key={`${book.slug}/${i}`} source={copyUrl(book, i, spread, box)} blur={book.blurs[i]!} fit={fill(i)} />
    ) : (
      <EndCard {...book.end} still />
    );
  // the Board's outline: the right half of a Spread until the Cover is turned (its back is the left half's Board, as
  // wide as the right one, #207)
  const from = !spread ? x : left === null ? x + w / 2 : x - board;
  const outline = { left: from, top: y - board, width: x + w + board - from, height: h + 2 * board };
  // the Board in the Cover's colour left of the spine and the Back cover's right of it (#468), and in the spine band's
  // either side of it, as the curl draws it (#208)
  const main = boardColours(book.end);
  const spine = (spread ? x + w / 2 : x) - from;
  const band = book.end.spine && {
    c: book.end.spine.colour,
    from: spine - book.end.spine.width * coverW,
    to: spine + book.end.spine.width * coverW,
  };
  const middle = band
    ? `${main.left} ${band.from}px, ${band.c} ${band.from}px ${band.to}px, ${main.right} ${band.to}px`
    : `${main.left} ${spine}px, ${main.right} ${spine}px`;
  const colour = band || main.left !== main.right ? `linear-gradient(to right, ${middle})` : main.left;
  return (
    <div
      className="face-board"
      data-spread={(spread && left !== null) || undefined}
      style={
        { ...outline, '--end-board': colour, '--spine': `${spine}px`, '--cover-w': `${coverW}px` } as CSSProperties
      }
    >
      {band && <BoardLinen spine={spine} width={Math.round(band.to - spine)} />}
      <div className="cube-page" style={{ width: w, height: h, left: x - from, top: board }}>
        {spread && (left === null ? <div /> : seeThrough ? <SeeThrough>{page(left)}</SeeThrough> : page(left))}
        {page(right)}
      </div>
    </div>
  );
}

/**
 * The pictures a Switch to this Book can show, as `Face` draws them: its Cover, the Pages open now and after a Turn either
 * way, and its Back cover.
 */
export function switchPictures(book: ScreenBook, shown: number, spread: boolean, box: Box): string[] {
  const count = book.pages.length;
  const step = spread ? 2 : 1;
  const pages = new Set([0]);
  for (const n of [shown, shown - step, shown + step]) {
    if (n < 0 || n > count) continue;
    const { left, right } = leaves(book, n, spread);
    if (left !== null) pages.add(left);
    pages.add(right);
  }
  const urls = [...pages].filter((i) => i < count).map((i) => copyUrl(book, i, spread, box)); // `count`: the End card
  if (book.back) urls.push(backUrl(book.aspect, book.back, spread, box));
  return urls;
}
