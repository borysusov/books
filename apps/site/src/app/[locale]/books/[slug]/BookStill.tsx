'use client';

import type { PageImage } from '@books/books';
import { bookPlaces, type Box } from '@books/page-curl/frame';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { boxOf } from '../../../../opening/face';
import { CoverPicture, Opening } from '../../../../opening/Opening';
import type { End } from './EndCard';

/**
 * The closed Book: the Cover, placed where the curl draws it, under the canvas. It is where the Opening lands and
 * what going back shrinks, and it stands in for the canvas until the Cover is drawn (the canvas is blank before, #68).
 */
export function ClosedBook({
  slug,
  cover,
  spine,
  aspect,
  spread,
  hidden,
}: {
  slug: string;
  cover: PageImage;
  spine: End['spine'];
  aspect: number;
  spread: boolean;
  hidden: boolean;
}) {
  // whole px from the curl's own fit, set before the View Transition's snapshot and on every resize
  const place = useCallback(
    (box: HTMLDivElement) => {
      const picture = box.firstElementChild as HTMLElement;
      const fit = () => {
        const { front } = bookPlaces({ aspect, coverAspect: cover.w / cover.h }, boxOf(box), spread);
        const { x, y, w, h } = front.large;
        // the right half of a Spread; the Cover is the front Board: as tall as the Board's outline, the whole image (#198), never short of the Board (#295)
        Object.assign(picture.style, {
          width: `${w}px`,
          height: `${h}px`,
          left: `${x}px`,
          top: `${y}px`,
        });
      };
      fit();
      const resize = new ResizeObserver(fit);
      resize.observe(box);
      return () => resize.disconnect();
    },
    [aspect, spread, cover],
  );
  return (
    <div ref={place} className="book-closed" aria-hidden style={hidden ? { visibility: 'hidden' } : undefined}>
      <Opening slug={slug}>
        <CoverPicture cover={cover} spine={spine} />
      </Opening>
    </div>
  );
}

/** How long a Book page waits for the still image's pictures before it goes on without them, ms. */
const PICTURE_CAP = 1000;
/** This document came by a refresh. */
const refreshed = () =>
  (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'reload';

/**
 * The Book at its open Page or End card, as a still image under the canvas (the Switch's `Face`): where the Opening
 * lands and what going back shrinks on any Page, and what shows until the curl has drawn, so a new curl (the Opening)
 * is never a blank Book (#157). The Book's box is measured before the View Transition's
 * snapshot.
 */
export function BookStill({
  slug,
  face,
  hidden,
  painted,
  onPainted,
}: {
  slug: string;
  face: (box: Box) => ReactNode;
  hidden: boolean;
  /** `onPainted` has run in this viewer. */
  painted: boolean;
  /** Its pictures are in, or have taken too long. */
  onPainted(): void;
}) {
  const [box, setBox] = useState<Box | null>(null);
  const still = useRef<HTMLDivElement>(null);
  // a refresh: the Visitor has just seen this Book sharp, and the browser has its pictures. Their blur placeholders
  // would only flash before them. By `box`, so not in the render that hydrates
  const quiet = !!box && !painted && refreshed();
  const tell = useEffectEvent(onPainted);
  useEffect(() => {
    if (!box) return;
    let on = true;
    const imgs = [...still.current!.querySelectorAll('img')].map((img) => img.decode().catch(() => {}));
    void Promise.race([Promise.all(imgs), new Promise((done) => setTimeout(done, PICTURE_CAP))]).then(
      () => on && tell(),
    );
    return () => {
      on = false;
    };
  }, [box]);
  const measure = useCallback((el: HTMLDivElement) => {
    const fit = () => {
      const box = boxOf(el);
      setBox((b) => (JSON.stringify(b) === JSON.stringify(box) ? b : box));
    };
    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  return (
    <div
      ref={measure}
      className="book-still"
      aria-hidden
      inert
      style={hidden || quiet ? { visibility: 'hidden' } : undefined}
    >
      <div ref={still} className="contents">
        {box && <Opening slug={slug}>{face(box)}</Opening>}
      </div>
    </div>
  );
}
