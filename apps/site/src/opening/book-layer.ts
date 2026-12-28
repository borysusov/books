import { buttonVariants } from '@books/ui';
import { phoneCopy, phoneView, stopPlace, stopStrips, stripGradient, type PageColours, type PhonePages } from './phone';
import { takePicture } from './picture-store';
import { glass, glassBars } from './safari-bars';

// How the Book looks as it opens and closes on a phone (book-opens.ts says when): the elements of the layer, and where
// each of them is at every moment. A moment goes from 0, the Book closed on the Shelf, to 1, its Page over the whole
// screen; closing runs through the same moments backwards. Only `transform` and `opacity` move.

/** What the layer draws of a Book's first Page. */
export type Look = PhonePages & PageColours & { blurs: (string | undefined)[] };
/** A box in the layer, CSS px. */
export type Place = { x: number; y: number; w: number; h: number };
/** An element, and how it looks at a `moment`. */
export type Part = [Element, (moment: number) => Keyframe];
/** One run of the layer: how long it takes, and the moment at each part `t` (0 to 1) of that time. */
export type Motion = { ms: number; moment: (t: number) => number };

const OPEN_MS = 900;
const CLOSE_MS = 640;
/** The response of the spring that brings the Book, s; it never bounces. */
const RESPONSE = 0.62;
/** The Cover is open and the Page all but whole here: closing starts from it, or its first frames would show nothing. */
const KNEE = 0.68;
/** The Opening gathers speed over its first frames: at the spring's full pull the Cover would leap where Safari loses one. */
const SOFT = 0.04;
/** How far off the eye is, in widths of the Cover at its largest. */
const DEPTH = 4.5;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** 0 before `from`, 1 after `to`, and smoothly from one to the other between. */
const ease = (from: number, to: number, t: number) => {
  const k = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return k * k * (3 - 2 * k);
};
const spring = (moment: number) => {
  const wt = ((2 * Math.PI) / RESPONSE) * moment * (OPEN_MS / 1000);
  return 1 - Math.exp(-wt) * (1 + wt);
};
/** How much of its way to the whole screen the Book has gone. */
const grown = (moment: number) => spring(moment) / spring(1);
/** How far the Cover has swung open. */
const swung = (moment: number) => ease(0.02, 0.66, moment);

const delayed = (t: number) => t - SOFT * (1 - Math.exp(-t / SOFT));
export const OPENING: Motion = { ms: OPEN_MS, moment: (t) => delayed(t) / delayed(1) };

/** The share of the closing's time to get to KNEE. */
const LEAD = 0.06;
/** The way back: at once to where the closing starts to show, then all the way, landing softly. */
export const CLOSING: Motion = {
  ms: CLOSE_MS,
  moment: (t) => {
    if (t < LEAD) return mix(1, KNEE, t / LEAD);
    const left = (at: number) => 1 - ease(-0.35, 1, at);
    return (KNEE * left((t - LEAD) / (1 - LEAD))) / left(0);
  },
};

const STEPS = 48;
/** The browser runs `part` through `motion` by itself. */
export const animate = ([el, look]: Part, { ms, moment }: Motion) => {
  const frames = Array.from({ length: STEPS + 1 }, (_, i) => look(moment(i / STEPS)));
  return el.animate(frames, { duration: ms, fill: 'both' });
};

/** Where `el` lies in the layer, which starts above the window, under the clock (`glassBars`). */
export const placeOf = (el: Element): Place => {
  const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
  return { x, y: y + glassBars().top, w, h };
};
/** Where a Cover's link lies, not as a press shrinks it. */
export function placeAtRest(link: HTMLElement): Place {
  const { x, y, w, h } = placeOf(link);
  const [restW, restH] = [link.offsetWidth, link.offsetHeight];
  return { x: x - (restW - w) / 2, y: y - (restH - h) / 2, w: restW, h: restH };
}

const div = (className: string, w?: number, h?: number) => {
  const el = document.createElement('div');
  el.className = className;
  if (w !== undefined) Object.assign(el.style, { width: `${w}px`, height: `${h}px` });
  return el;
};

/** The Shelf's Cover in `link`, for the layer. */
export function coverOf(link: HTMLElement): HTMLElement {
  const cover = link.querySelector('picture')!.cloneNode(true) as HTMLElement;
  for (const img of cover.querySelectorAll('img')) img.decoding = 'sync';
  return cover;
}

/** The first Page, or Spread, as PhoneBook's still image draws it (PhonePage.tsx), for a Book screen that is not there yet. */
export function firstPage(book: Look): HTMLElement {
  const { spread, stops, size } = phoneView(book, glass());
  const still = div('phone-still');
  for (const stop of stops.slice(1, spread ? 3 : 2)) {
    const place = stopPlace(book, stop, size);
    const page = document.createElement('span');
    page.className = 'phone-page';
    page.style.backgroundImage = `url(${book.blurs[stop.page]})`;
    const copy = document.createElement('span');
    copy.className = 'phone-copy';
    copy.style.cssText = `margin-left:${place.x}px;margin-top:${place.y}px;width:${place.w}px;height:${place.h}px`;
    const img = new Image();
    img.decoding = 'sync';
    img.src = phoneCopy(book.pages[stop.page]!, place);
    copy.append(img);
    page.append(copy);
    for (const strip of stopStrips(book, stop, size)) {
      const el = document.createElement('span');
      el.className = 'phone-strip';
      const { x, y, w, h } = strip.r;
      el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:${stripGradient(strip)}`;
      page.append(el);
    }
    still.append(page);
  }
  return still;
}

/** The Book screen's still image as it lies now, with pictures already decoded: a plain copy's could come a moment late, over their blur. */
export function copyOfStill(still: HTMLElement): HTMLElement {
  const copy = still.cloneNode(true) as HTMLElement;
  copy.style.visibility = '';
  for (const img of copy.querySelectorAll('img')) {
    const decoded = takePicture(img.getAttribute('src') ?? '');
    if (!decoded) continue;
    decoded.className = img.className;
    decoded.style.cssText = img.style.cssText;
    img.replaceWith(decoded);
  }
  return copy;
}

const CHEVRON_LEFT =
  '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';

/**
 * Draws the layer, not moving yet and out of sight: `cover` over `still`, the Cover lying `at` on the Shelf. Returns its
 * element, the Page's frame, its back button, and its parts for a Book that lies `from` there.
 */
export function drawLayer(cover: HTMLElement, still: HTMLElement, at: Place) {
  const { w: screenW, h: screenH } = glass();
  const bars = glassBars();
  const stage = div('book-opens');
  stage.style.setProperty('--glass-top', `${bars.top}px`);
  stage.style.setProperty('--glass-bottom', `${bars.bottom}px`);
  stage.setAttribute('aria-hidden', 'true');
  // the eye stands off by the open Cover's own width: nearer, its free edge would loom and look stretched
  const widest = at.w * Math.max(screenW / at.w, screenH / at.h);
  stage.style.setProperty('--depth', `${Math.max(screenH * 2.2, widest * DEPTH)}px`);
  const shadow = div('book-opens-part book-opens-shadow', at.w, at.h);
  const frame = div('book-opens-frame', screenW, screenH);
  const page = div('book-opens-part phone-screen', screenW, screenH);
  const shade = div('book-opens-part book-opens-shade', screenW, screenH);
  const board = div('book-opens-part book-opens-cover', at.w, at.h);
  page.append(still);
  frame.append(page, shade);
  board.append(cover);
  // it looks as PhoneBook's own
  const back = div(`${buttonVariants({ variant: 'ghost', size: 'icon' })} phone-back book-opens-back`);
  back.innerHTML = CHEVRON_LEFT;
  stage.append(shadow, frame, board, back);
  document.body.append(stage);

  const parts = (from: Place): Part[] => {
    /** The Page's box: from the Cover's place to the whole screen. */
    const box = (moment: number): Place => {
      const p = grown(moment);
      return { x: mix(from.x, 0, p), y: mix(from.y, 0, p), w: mix(from.w, screenW, p), h: mix(from.h, screenH, p) };
    };
    // the Cover is board: it grows by one scale both ways, and always hides the Page's box while it is shut
    const coverAt = (moment: number) => {
      const { x, y, w, h } = box(moment);
      const scale = Math.max(w / from.w, h / from.h);
      return `translate(${x}px,${y + (h - from.h * scale) / 2}px) scale(${(scale * from.w) / at.w})`;
    };
    const frameAt = (moment: number) => {
      const { x, y, w, h } = box(moment);
      return `translate(${x}px,${y}px) scale(${w / screenW},${h / screenH})`;
    };
    /** Undoes the frame's stretch: the Page is cut, never stretched. */
    const pageAt = (moment: number) => {
      const { w, h } = box(moment);
      const [sx, sy] = [w / screenW, h / screenH];
      const scale = Math.max(sx, sy);
      const [x, y] = [(w - screenW * scale) / 2 / sx, (h - screenH * scale) / 2 / sy];
      return `translate(${x}px,${y}px) scale(${scale / sx},${scale / sy})`;
    };
    return [
      // the Shelf's own shadow, with the Book all the way; gone before the Cover has swung clear of the Page's edge
      [shadow, (m) => ({ transform: coverAt(m), opacity: 1 - ease(0.05, 0.6, grown(m)) })],
      // closed, its square corners would show behind the Cover's round ones
      [frame, (m) => ({ transform: frameAt(m), opacity: ease(0, 0.03, m) })],
      [page, (m) => ({ transform: pageAt(m) })],
      [shade, (m) => ({ opacity: 1 - swung(m) })],
      [board, (m) => ({ transform: `${coverAt(m)} rotateY(${-swung(m) * 125}deg)` })],
      [back, (m) => ({ opacity: ease(0.35, 0.7, m) })],
    ];
  };
  return { stage, frame, back, parts };
}

/** The home screen steps back a little and fades as the Book comes. */
export const homePart = (home: Element): Part => [
  home,
  (m) => ({ transform: `scale(${mix(1, 0.94, grown(m))})`, opacity: 1 - ease(0.25, 0.95, grown(m)) }),
];
