'use client';

import type { Book, PageImage } from '@books/books';
import { useSyncExternalStore, ViewTransition, type ComponentProps, type CSSProperties, type ReactNode } from 'react';

// The Opening's pieces the Shelf and the Book screen share (docs/plan.md "Opening"); the Shelf imports nothing from
// the Book page's folder.

// three.js stays in its own chunk, loaded only in the browser: the Shelf asks for it, so the Book screen has it ready
let curl: typeof import('@books/page-curl/react') | undefined;
export const loadCurl = () => import('@books/page-curl/react').then((m) => (curl = m));
/** The curl's code, once in. */
export const loadedCurl = () => curl;

/** A Spread needs a landscape screen that is not a phone on its side (those are under 500 px tall). */
export const WIDE = '(orientation: landscape) and (min-height: 500px)';
/** A phone: its main input is a finger, and its window is under 500 px on the shorter side (docs/plan.md "Book on a phone"). CSS has the same query (globals.css). */
export const PHONE = '(pointer: coarse) and (max-width: 499.98px), (pointer: coarse) and (max-height: 499.98px)';
export const REDUCE = '(prefers-reduced-motion: reduce)';

export function useMedia(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const m = matchMedia(query);
      m.addEventListener('change', onChange);
      return () => m.removeEventListener('change', onChange);
    },
    () => matchMedia(query).matches,
    () => false,
  );
}

// the Cover's thumbnails, then the viewer copies for a big Cover on a dense screen
const shelfCopies = (img: PageImage) => [...(img.thumbs ?? []), ...img.variants];
const srcSet = (img: PageImage, format: 'avif' | 'webp') =>
  shelfCopies(img)
    .map((v) => `${v[format]} ${v.w}w`)
    .join(', ');
// the width of `.shelf li` in globals.css: at most 60% of the window tall, ~75% of a phone's width, a third of a wider one
const sizes = (aspect: number) => {
  const tall = `${(60 * aspect).toFixed(2)}vh`;
  return `(max-width: 40rem) min(75vw, ${tall}), min(${tall}, (100vw - 5.5rem) / 3)`;
};

/** The copies of a Book's Cover the Shelf shows it in, for `loadPicture`. */
export const shelfCover = (cover: PageImage) => ({
  srcSet: srcSet(cover, 'avif'),
  sizes: sizes(cover.w / cover.h),
});

/** The linen on a Cover's spine band (globals.css, #423): the first child of whatever draws the band after its picture. */
export const Linen = ({ spine }: { spine: Book['spine'] }) =>
  spine ? <span className="linen" style={{ width: `${spine.width * 100}%` }} /> : null;

/**
 * A Book's Cover as the Shelf shows it. The closed Book on the Book screen uses the same `srcset` and `sizes`, so
 * the browser picks the copy the Shelf already has and the Opening does not wait for a download.
 */
export function CoverPicture({
  cover,
  spine,
  fetchPriority,
}: {
  cover: PageImage;
  /** The band along the Cover's spine, if it has one: it is drawn as linen. */
  spine: Book['spine'];
  fetchPriority?: ComponentProps<'img'>['fetchPriority'];
}) {
  return (
    // the blur placeholder is drawn behind the image by `.cover-picture::before` (globals.css)
    <picture className="cover-picture" style={{ '--blur': `url(${cover.blurDataURL})` } as CSSProperties}>
      <source type="image/avif" srcSet={srcSet(cover, 'avif')} sizes={sizes(cover.w / cover.h)} />
      <img
        src={shelfCopies(cover)[0]!.webp}
        srcSet={srcSet(cover, 'webp')}
        sizes={sizes(cover.w / cover.h)}
        width={cover.w}
        height={cover.h}
        alt=""
        fetchPriority={fetchPriority}
        {...{ elementtiming: 'cover' }} // when the Shelf's Covers reach the screen (`holdRise`)
      />
      <Linen spine={spine} />
    </picture>
  );
}

/**
 * The Opening (#11): the Cover of Book `slug`, on the Shelf and as the closed Book, named for its Book, so a
 * navigation between the two grows it from one place into the other (View Transitions) and going back shrinks it.
 * Nothing else moves it (`default="none"`); under reduced motion it stays still and the Screens crossfade (ScreenFade).
 * On a phone the Cover grows straight into the full-screen Page (globals.css `phone-opening`).
 * Only the class changes with the media query: a different element type would remount the Shelf or the Book.
 */
export function Opening({ slug, children }: { slug: string; children: ReactNode }) {
  const reduce = useMedia(REDUCE);
  const phone = useMedia(PHONE);
  return (
    <ViewTransition name={`cover-${slug}`} share={reduce ? 'none' : phone ? 'phone-opening' : 'auto'} default="none">
      {children}
    </ViewTransition>
  );
}

/**
 * Around a whole Screen, above its DOM: under reduced motion a navigation to or from it crossfades (the Opening's
 * stand-in). React runs an enter or exit only for a `<ViewTransition>` with no element of the Screen above it.
 * `under`: the home screen, which on a phone stays under the growing Cover (globals.css `phone-under`).
 */
export function ScreenFade({ under, children }: { under?: boolean; children: ReactNode }) {
  const reduce = useMedia(REDUCE);
  const phone = useMedia(PHONE);
  const fade = reduce ? 'auto' : phone && under ? 'phone-under' : 'none';
  return (
    <ViewTransition enter={fade} exit={fade} default="none">
      {children}
    </ViewTransition>
  );
}
