import { PHONE } from './Opening';

// Once a sharp picture of a Page or a Cover has been on the screen, nothing softer may take its place, in any hand-over:
// the still image, the cube's faces, a resize (#425). A new `<img>` cannot promise that: Safari asks for its picture
// anew, though another element has just shown it, and paints the blur placeholder till it is in. So the elements
// themselves are handed over: each picture has a spare one, loaded and decoded, which `Picture` puts in the page.

/** A picture: the URL of one copy, or the copies the browser picks from. */
export type Source = string | { srcSet: string; sizes: string };
export const keyOf = (source: Source) => (typeof source === 'string' ? source : source.srcSet);

type Entry = {
  /** Loaded and decoded, and in no page. */
  spare?: HTMLImageElement;
  done: Promise<void>;
  /** It is one copy, by its URL: `keepPictures` lets go of those alone. */
  single: boolean;
};
const entries = new Map<string, Entry>();

export function newImage(source: Source): HTMLImageElement {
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
  const keep = () => {
    entry.spare ??= img;
  };
  const forget = () => {
    if (entries.get(key) === entry) entries.delete(key);
  };
  const entry: Entry = { single: typeof source === 'string', done: img.decode().then(keep, forget) };
  entries.set(key, entry);
  return entry.done;
}

/**
 * Lays the spare element of a Cover's picture over `img`, which shows the same one, until `img` has had time to paint it
 * itself: a new element's picture can come a few frames late in Safari, also when it is loaded (#486).
 */
export function coverFor(img: HTMLImageElement, srcSet: string) {
  const spare = entries.get(srcSet)?.spare;
  if (!spare) return;
  Object.assign(spare.style, { position: 'absolute', inset: '0' });
  img.after(spare); // under the linen
  const lift = () => setTimeout(() => spare.remove(), 1000);
  void img.decode().then(lift, lift);
}

/** Whether a picture's spare element is loaded and decoded. */
export const pictureIn = (source: Source) => !!entries.get(keyOf(source))?.spare;

/**
 * On a phone the next spare is made a second later: while it decodes, Safari paints the placeholder of the one just put in
 * the page, for ~0.2 s of the Opening. Only one element there shows a Page's picture at a time.
 */
const later = new Map<string, ReturnType<typeof setTimeout>>();

/** The picture's spare element, and another in its place; none while it loads. */
export function takePicture(source: Source): HTMLImageElement | undefined {
  const key = keyOf(source);
  const img = entries.get(key)?.spare;
  if (!img) return;
  entries.delete(key);
  if (matchMedia(PHONE).matches) {
    const load = () => {
      later.delete(key);
      void loadPicture(source);
    };
    later.set(key, setTimeout(load, 1000));
  } else void loadPicture(source);
  return img;
}

/** An element no longer in the page is the spare one, until its picture has another. */
export function giveBack(source: Source, img: HTMLImageElement) {
  const key = keyOf(source);
  if (later.has(key)) {
    clearTimeout(later.get(key));
    later.delete(key);
    entries.set(key, { single: typeof source === 'string', done: Promise.resolve() });
  }
  const entry = entries.get(key);
  if (entry && img.complete && img.naturalWidth) entry.spare ??= img;
}

/** Lets go of every single copy but those at `urls`. */
export function keepPictures(urls: Set<string>) {
  for (const [key, { single }] of entries) if (single && !urls.has(key)) entries.delete(key);
}
