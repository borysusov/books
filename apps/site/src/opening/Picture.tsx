'use client';

import { useLayoutEffect, useRef, type CSSProperties } from 'react';

// Once a sharp picture of a Page or a Cover has been on the screen, nothing softer may take its place, in any hand-over:
// the still image, the cube's faces, a resize (#425). A new `<img>` cannot promise that: Safari asks for its picture
// anew, though another element has just shown it, and paints the blur placeholder till it is in. So the elements
// themselves are handed over: each picture has a spare one, loaded and decoded, which `Picture` puts in the page.

/** A picture: the URL of one copy, or the copies the browser picks from. */
export type Source = string | { srcSet: string; sizes: string };
const keyOf = (source: Source) => (typeof source === 'string' ? source : source.srcSet);

type Entry = { spare?: HTMLImageElement; done: Promise<void> };
const entries = new Map<string, Entry>();

function newImage(source: Source): HTMLImageElement {
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.decoding = 'sync'; // or the browser may paint the box first, and the picture a few frames later
  if (typeof source === 'string') img.src = source;
  else Object.assign(img, { sizes: source.sizes, srcset: source.srcSet });
  return img;
}

/** Loads and decodes a picture's spare element; resolves also when that fails, and the next call tries again. */
export function loadPicture(source: Source): Promise<void> {
  const key = keyOf(source);
  const known = entries.get(key);
  if (known) return known.done;
  const img = newImage(source);
  const entry: Entry = {
    done: img.decode().then(
      () => void (entry.spare ??= img),
      () => void (entries.get(key) === entry && entries.delete(key)),
    ),
  };
  entries.set(key, entry);
  return entry.done;
}

/** Whether a picture's spare element is loaded and decoded. */
export const pictureIn = (source: Source) => !!entries.get(keyOf(source))?.spare;

/** The picture's spare element, and another in its place; none while it loads. */
function take(source: Source): HTMLImageElement | undefined {
  const key = keyOf(source);
  const img = entries.get(key)?.spare;
  if (!img) return;
  entries.delete(key);
  void loadPicture(source);
  return img;
}

/** An element no longer in the page is the spare one, until its picture has another. */
function giveBack(source: Source, img: HTMLImageElement) {
  const entry = entries.get(keyOf(source));
  if (entry && img.complete && img.naturalWidth) entry.spare ??= img;
}

/** Lets go of every single copy but those at `urls`. */
export function keepPictures(urls: Set<string>) {
  for (const key of entries.keys()) if (!key.includes(' ') && !urls.has(key)) entries.delete(key);
}

/**
 * A picture, whole at once: over its `blur` placeholder until it is in, if no element with it is at hand. A new `source`
 * (a larger copy after a resize) replaces the one shown only once it is in. Give another picture another `key`.
 */
export function Picture({
  source,
  blur,
  fit,
  className = '',
}: {
  source: Source;
  blur?: string;
  fit?: CSSProperties['objectFit'];
  className?: string;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const shown = useRef<{ source: Source; img: HTMLImageElement } | null>(null);
  const key = keyOf(source);
  useLayoutEffect(() => {
    let on = true;
    const show = (img: HTMLImageElement) => {
      const was = shown.current;
      host.current!.replaceChildren(img);
      shown.current = { source, img };
      if (was) giveBack(was.source, was.img);
    };
    if (!shown.current || keyOf(shown.current.source) !== key) {
      const img = take(source);
      if (img) show(img);
      else {
        // nothing sharp to keep: this one shows as it comes
        if (!shown.current) show(newImage(source));
        void loadPicture(source).then(() => {
          if (!on || !shown.current || keyOf(shown.current.source) === key) return;
          const late = take(source);
          if (late) dress(late);
          if (late) show(late);
        });
      }
    }
    function dress(img: HTMLImageElement) {
      img.className = className;
      img.style.backgroundImage = blur ? `url(${blur})` : '';
      img.style.objectFit = fit ?? '';
    }
    dress(shown.current!.img);
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` is the source
  }, [key, blur, fit, className]);
  useLayoutEffect(
    () => () => {
      const was = shown.current;
      shown.current = null;
      if (!was) return;
      was.img.remove();
      giveBack(was.source, was.img);
    },
    [],
  );
  return <span ref={host} className="contents" />;
}
