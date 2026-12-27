import { fadeOf, stripsAt, type Strip } from '@books/page-curl/crop';
import { buttonVariants } from '@books/ui';
import { leaveBars, showBars } from './bars';
import { takePicture } from './Picture';
import { glass, glassBars, phoneCopy, phoneView, stopPlace, type PhonePages } from './phone';

// The Opening on a phone: the Book comes to the Visitor as its Cover swings open on the spine, and Page 1 inside grows to
// the whole screen; going back closes it onto the Shelf. A layer of its own over both Screens, not a View Transition:
// Safari sizes that one's picture on the page's own thread, which a navigation holds up, so it stood still and then
// jumped. Here only `transform` and `opacity` move, which Safari runs beside the page, and the Screens change under it.

/** What the layer draws of a Book's first Page. */
export type Look = PhonePages & {
  blurs: (string | undefined)[];
  bars: ([string, string][] | undefined)[];
  sides: ([string, string] | undefined)[];
};
type Place = { x: number; y: number; w: number; h: number };
/** An element, and how it looks at the moment `m` of the Opening, `t` (0 to 1) into the running animation. */
type Part = [Element, (m: number, t: number) => Keyframe];

const OPEN_MS = 900;
const RESPONSE = 0.62; // of the spring that brings the Book, s; it never bounces
const CLOSE_MS = 640;
/** The Cover is open and the Page all but whole here: going back starts from it, or its first moments would show nothing. */
const KNEE = 0.68;
/** The Page covers the Shelf from here on, so the Screens may change under it, ms from the start. */
const COVERED_MS = 420;
/** The Book screen has long been there by then, ms. */
const SHOWN_MS = 8000;
const STEPS = 48;
/** How far off the eye is, in widths of the Cover at its largest. */
const DEPTH = 4.5;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (from: number, to: number, t: number) => {
  const k = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return k * k * (3 - 2 * k);
};
const spring = (m: number) => {
  const wt = ((2 * Math.PI) / RESPONSE) * m * (OPEN_MS / 1000);
  return 1 - Math.exp(-wt) * (1 + wt);
};
const grown = (m: number) => spring(m) / spring(1);
const turned = (m: number) => ease(0.02, 0.66, m);
/** The Opening gathers speed over its first frames: at the spring's full pull the Cover would leap where Safari loses one. */
const SOFT = 0.04;
const late = (t: number) => t - SOFT * (1 - Math.exp(-t / SOFT));
const softly = (t: number) => late(t) / late(1);

type Layer = {
  slug: string;
  stage: HTMLElement;
  back: HTMLElement;
  parts: (from: Place) => Part[];
  anims: Animation[];
  /** Where the Book lies on the Shelf. */
  from: Place;
  /** The moment `t` (0 to 1) of the running animations stands for. */
  when: (t: number) => number;
  /** How much of the bar's colour lies over the Page under the clock then. */
  clock: (t: number) => number;
  ms: number;
  closing: boolean;
  timer?: ReturnType<typeof setTimeout>;
  goBack?: () => void;
  /** The back button was pressed before the Book screen came. */
  wanted?: boolean;
  /** The Book's place on the Shelf, empty while the layer has the Book. */
  link?: HTMLElement;
  shown?: Promise<unknown>;
};
let layer: Layer | undefined;
/** The Cover of the Book opened last, for the way back. */
let kept: { slug: string; cover: HTMLElement; at: Place } | undefined;

/** The layer is over the Screens. */
export const bookMoving = () => !!layer;

const div = (className: string, w?: number, h?: number) => {
  const el = document.createElement('div');
  el.className = className;
  if (w !== undefined) Object.assign(el.style, { width: `${w}px`, height: `${h}px` });
  return el;
};
/** Where `el` lies in the layer, which starts above the window, under the clock (phone.ts `glassBars`). */
const placeOf = (el: Element): Place => {
  const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
  return { x, y: y + glassBars().top, w, h };
};
const decoded = (el: Element) =>
  Promise.race([
    Promise.allSettled(Array.from(el.querySelectorAll('img'), (i) => i.decode())),
    new Promise((r) => setTimeout(r, 250)),
  ]);
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

/** The first Page, or Spread, as PhoneBook's still image draws it. */
function firstPage(book: Look): HTMLElement {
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
    const [bars, sides] = [book.bars[stop.page]?.[stop.part], book.sides[stop.page]];
    if (bars && sides)
      for (const s of stripsAt(place, size, { top: bars[0], bottom: bars[1], left: sides[0], right: sides[1] }))
        page.append(stripOf(s));
    still.append(page);
  }
  return still;
}
function stripOf(strip: Strip) {
  const el = document.createElement('span');
  el.className = 'phone-strip';
  const { x, y, w, h } = strip.r;
  const stops = fadeOf(strip).map(([at, colour]) => `${colour} ${at * 100}%`);
  el.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px;background:linear-gradient(to ${strip.to},${stops.join(',')})`;
  return el;
}

/** The layer with `cover` over `still`, not moving yet and out of sight. */
function make(slug: string, cover: HTMLElement, still: HTMLElement, at: Place): Layer {
  const { w: W, h: H } = glass();
  const bars = glassBars();
  const stage = div('book-opens');
  stage.style.setProperty('--glass-top', `${bars.top}px`);
  stage.style.setProperty('--glass-bottom', `${bars.bottom}px`);
  stage.setAttribute('aria-hidden', 'true');
  // the eye stands off by the open Cover's own width: nearer, its free edge would loom and look stretched
  const widest = at.w * Math.max(W / at.w, H / at.h);
  stage.style.setProperty('--depth', `${Math.max(H * 2.2, widest * DEPTH)}px`);
  const shadow = div('book-opens-part book-opens-shadow', at.w, at.h);
  const frame = div('book-opens-frame', W, H);
  const page = div('book-opens-part phone-screen', W, H);
  const shade = div('book-opens-part book-opens-shade', W, H);
  const board = div('book-opens-part book-opens-cover', at.w, at.h);
  page.append(still);
  frame.append(page, shade);
  board.append(cover);
  // drawn by hand, as nothing here is React's: it looks as PhoneBook's own, with the ChevronLeftIcon
  const back = div(`${buttonVariants({ variant: 'ghost', size: 'icon' })} phone-back book-opens-back`);
  back.innerHTML =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
  const clock = div('book-opens-part book-opens-clock', W, bars.top);
  stage.append(shadow, frame, board, clock, back);
  document.body.append(stage);
  const parts = (from: Place): Part[] => {
    const box = (m: number): Place => {
      const p = grown(m);
      return { x: mix(from.x, 0, p), y: mix(from.y, 0, p), w: mix(from.w, W, p), h: mix(from.h, H, p) };
    };
    // the Cover is board: it grows by one scale both ways, and always hides the Page's box while it is shut
    const cover = (m: number) => {
      const q = box(m);
      const s = Math.max(q.w / from.w, q.h / from.h);
      return `translate(${q.x}px,${q.y + (q.h - from.h * s) / 2}px) scale(${(s * from.w) / at.w})`;
    };
    return [
      // the Shelf's own shadow, with the Book all the way: it would come a moment after it otherwise
      [
        shadow,
        // gone before the Cover has swung clear of the Page's edge
        (m) => ({ transform: cover(m), opacity: 1 - ease(0.05, 0.6, grown(m)) }),
      ],
      [
        frame,
        (m) => {
          const q = box(m);
          return {
            transform: `translate(${q.x}px,${q.y}px) scale(${q.w / W},${q.h / H})`,
            opacity: ease(0, 0.03, m), // closed, its square corners would show behind the Cover's round ones
          };
        },
      ],
      // undoes the frame's stretch: the Page is cut, never stretched
      [
        page,
        (m) => {
          const q = box(m);
          const s = Math.max(q.w / W, q.h / H);
          const [sx, sy] = [q.w / W, q.h / H];
          return {
            transform: `translate(${(q.w - W * s) / 2 / sx}px,${(q.h - H * s) / 2 / sy}px) scale(${s / sx},${s / sy})`,
          };
        },
      ],
      [shade, (m) => ({ opacity: 1 - turned(m) })],
      [board, (m) => ({ transform: `${cover(m)} rotateY(${-turned(m) * 125}deg)` })],
      // the page shows under the clock only once the Book screen is there: until then the bar's colour
      [clock, (_, t) => ({ opacity: l.clock(t) })],
      [back, (m) => ({ opacity: ease(0.35, 0.7, m) })],
    ];
  };
  const l: Layer = {
    slug,
    stage,
    back,
    parts,
    anims: [],
    from: at,
    when: softly,
    clock: (t) => 1 - ease(KNEE, 1, l.when(t)),
    ms: OPEN_MS,
    closing: false,
  };
  return l;
}

const home = () => document.querySelector('.home');
const homePart = (el: Element): Part => [
  el,
  (m) => ({ transform: `scale(${mix(1, 0.94, grown(m))})`, opacity: 1 - ease(0.25, 0.95, grown(m)) }),
];
const animate = (l: Layer, [el, look]: Part) =>
  el.animate(
    Array.from({ length: STEPS + 1 }, (_, i) => look(l.when(i / STEPS), i / STEPS)),
    { duration: l.ms, fill: 'both' },
  );
/** Runs the layer's parts by `l.when`, the ones before them dropped. */
function run(l: Layer) {
  const was = l.anims;
  const under = home();
  l.anims = [...l.parts(l.from), ...(under?.checkVisibility() ? [homePart(under)] : [])].map((p) => animate(l, p));
  for (const a of was) a.cancel();
  return Promise.all(l.anims.map((a) => a.finished));
}
/** `l` lies over the Screens from now on. The browser's own Back or Forward shows its Screen at once. */
function lay(l: Layer) {
  drop();
  layer = l;
  addEventListener('popstate', drop);
}
function drop() {
  const l = layer;
  layer = undefined;
  removeEventListener('popstate', drop);
  if (!l) return;
  l.goBack = undefined;
  if (l.link) l.link.style.visibility = '';
  clearTimeout(l.timer);
  for (const a of l.anims) a.cancel();
  l.stage.remove();
  delete document.documentElement.dataset.bookOpens;
}
/** The finger went elsewhere: what it had made ready goes. */
export function neverMind() {
  clearTimeout(lifted);
  leaving?.layer.stage.remove();
  leaving = undefined;
}
/** The finger lifts: a tap comes right after it, or never. */
export function letGo() {
  clearTimeout(lifted);
  lifted = setTimeout(neverMind, 300);
}
let lifted: ReturnType<typeof setTimeout> | undefined;

/** Opens the Book of `link`; `go` changes the Screens, under the Page. */
export async function openBook(slug: string, link: HTMLElement, book: Look, go: () => void) {
  drop(); // the last Book, still closing
  neverMind();
  const cover = link.querySelector('picture')!.cloneNode(true) as HTMLElement;
  for (const img of cover.querySelectorAll('img')) img.decoding = 'sync';
  const l = make(slug, cover, firstPage(book), restOf(link));
  lay(l);
  await decoded(cover); // which the Shelf has; Page 1 comes over its placeholder if it is late
  if (layer !== l) return;
  l.from = placeOf(link); // now: the row may still glide
  document.documentElement.dataset.bookOpens = '';
  l.link = link;
  link.style.visibility = 'hidden';
  l.stage.dataset.seen = '';
  const { spread, stops } = phoneView(book, glass());
  const first = stops[spread ? 2 : 1]; // the right one of a Spread, as PhoneBook
  const colours = first && book.bars[first.page]?.[first.part];
  if (colours) showBars(colours);
  const over = run(l);
  l.goBack = () => {
    // before the Screens change: the same Book closes again
    clearTimeout(l.timer);
    leaveBars();
    void shut(l);
  };
  l.back.addEventListener('touchstart', watchPinch, { passive: true });
  l.back.addEventListener('touchmove', watchPinch, { passive: true });
  l.back.addEventListener('touchend', liftBack);
  l.back.addEventListener('click', () => {
    if (l.closing) return;
    l.back.dataset.pressed = ''; // it was taken, also where the Book screen has yet to come
    l.goBack?.();
  });
  kept = {
    slug,
    cover: l.stage.querySelector('picture')!,
    at: restOf(link),
  };
  let arrived = () => {};
  l.shown = new Promise<void>((r) => (arrived = r));
  shownHere = async (el) => {
    await decoded(el);
    arrived();
  };
  l.timer = setTimeout(() => {
    l.goBack = () => (l.wanted = true); // the Book screen closes it, once it is there
    go();
  }, COVERED_MS);
  // or the Screen never comes: whatever is there instead has to show
  await Promise.all([over, Promise.race([l.shown, new Promise((r) => setTimeout(r, SHOWN_MS))])]).catch(() => {});
  if (layer !== l || l.closing) return;
  delete document.documentElement.dataset.bookOpens;
  await nextFrame();
  if (layer !== l || l.closing) return;
  const { goBack } = l;
  drop();
  l.goBack = goBack; // a finger still on this button goes back as it lifts
}
let shownHere: ((el: HTMLElement) => void) | undefined;
/** The Book screen is there, under the layer; `goBack` closes the Book. */
export function bookShown(el: HTMLElement, goBack: () => void) {
  waiting = undefined;
  shownHere?.(el);
  if (!layer) return;
  layer.goBack = goBack;
  if (layer.wanted) goBack();
}

/** Runs `l` back onto its place on the Shelf, or where that was, from wherever it is. */
async function shut(l: Layer) {
  const t = Number(l.anims[0]?.currentTime ?? l.ms) / l.ms;
  const from = l.anims.length ? l.when(Math.min(1, t)) : 1;
  l.closing = true;
  l.stage.dataset.closing = '';
  if (l.link) l.from = restOf(l.link);
  const start = Math.min(from, KNEE);
  const lead = from > start ? 0.06 : 0;
  const speed = 1 - ease(-0.35, 1, 0); // it sets off at once and lands softly
  l.when = (k) =>
    k < lead ? mix(from, start, k / lead) : (start * (1 - ease(-0.35, 1, (k - lead) / (1 - lead)))) / speed;
  l.ms = CLOSE_MS * Math.max(0.45, start / KNEE);
  // by the time, not the moment: the closing is at KNEE in two frames, and the Page there would be gone at once
  const bare = ease(KNEE, 1, from);
  l.clock = (k) => 1 - bare * (1 - ease(0, 0.22, k));
  void run(l).catch(() => {});
  await until(() => layer !== l || l.anims.every((a) => a.playState === 'finished'));
  if (layer !== l) return;
  await until(() => layer !== l || !!l.link, 3000); // the Shelf comes late on a slow phone
  if (layer !== l) return;
  if (l.link) l.link.style.visibility = '';
  l.stage.dataset.landed = ''; // one shadow takes the other's place in the same frame
  await nextFrame();
  if (layer === l) drop();
}
/** Where a Cover's link lies, not as a press shrinks it. */
function restOf(link: HTMLElement): Place {
  const { x, y, w, h } = placeOf(link);
  const [rw, rh] = [link.offsetWidth, link.offsetHeight];
  return { x: x - (rw - w) / 2, y: y - (rh - h) / 2, w: rw, h: rh };
}
const until = async (yes: () => boolean, ms = Infinity) => {
  for (const t = performance.now(); !yes() && performance.now() - t < ms;) await nextFrame();
};

/** Two frames: the back button shows the press before the page gets busy, ms. */
const PRESSED_MS = 32;
/** A finger is on the back button: the closing Book is made ready, once the button shows it. */
export function pressBack(slug: string, still: HTMLElement) {
  neverMind();
  lifted = setTimeout(() => readyToClose(slug, still), PRESSED_MS);
}
/** Two fingers are on the glass, one of them on the back button: a zoom, not a press. */
let pinched = false;
/** For the button's `touchstart` and `touchmove`. */
export function watchPinch(e: { type: string; touches: ArrayLike<unknown> }) {
  pinched = e.touches.length > 1 || (e.type === 'touchmove' && pinched);
}
/**
 * A finger lifts from a back button: it clicks here, on it or a little beside it. Safari sends no click after a long press
 * or a slide, nor where the button under the finger was another one's when it came down (the layer's, then the Book screen's).
 */
export function liftBack(e: {
  currentTarget: EventTarget | null;
  changedTouches: ArrayLike<{ clientX: number; clientY: number }>;
  preventDefault: () => void;
}) {
  e.preventDefault(); // or the browser's own click comes too, by then maybe on a Cover
  if (pinched) return neverMind();
  const button = e.currentTarget as HTMLElement;
  const { clientX, clientY } = e.changedTouches[0]!;
  const { x, y, width } = button.getBoundingClientRect();
  const near = (d: number) => Math.abs(d - width / 2) < 1.2 * width;
  if (!button.isConnected || (near(clientX - x) && near(clientY - y))) button.click();
}

let leaving: { slug: string; layer: Layer; drawn: Promise<unknown> } | undefined;
/** The closing Book is made and drawn unseen, `still` its Page as it lies. */
function readyToClose(slug: string, still: HTMLElement) {
  if (layer || kept?.slug !== slug) return;
  neverMind();
  const copy = copyOf(still);
  leaving = { slug, layer: make(slug, kept.cover, copy, kept.at), drawn: decoded(copy) };
}
function copyOf(still: HTMLElement) {
  const copy = still.cloneNode(true) as HTMLElement;
  copy.style.visibility = '';
  for (const img of copy.querySelectorAll('img')) {
    const own = takePicture(img.getAttribute('src') ?? ''); // decoded: a copy's picture would come late
    if (!own) continue;
    own.className = img.className;
    own.style.cssText = img.style.cssText;
    img.replaceWith(own);
  }
  return copy;
}
/** After a direct visit there is no Cover to close yet: the Page to close waits here for the Shelf to bring it. */
let waiting: { slug: string; still: HTMLElement } | undefined;
/** Closes the open Book, `still` its Page as it lies; `go` changes the Screens. */
export async function closeBook(slug: string, still: HTMLElement, go: () => void) {
  if (layer?.closing || waiting) return; // pressed twice
  if (!layer) {
    if (leaving?.slug !== slug) readyToClose(slug, still);
    if (!leaving) {
      const own = (waiting = { slug, still: copyOf(still) });
      setTimeout(() => {
        if (waiting === own) waiting = undefined; // no Shelf came: the button works again
      }, 3000);
      await decoded(own.still);
      return go();
    }
    const { layer: made, drawn } = leaving;
    leaving = undefined;
    made.closing = true;
    lay(made);
    await drawn;
    if (layer !== made) return;
  }
  const l = layer!;
  if (l.link) l.link.style.visibility = ''; // of the Shelf left; the one to come brings its own
  l.link = undefined;
  document.documentElement.dataset.bookOpens = '';
  l.stage.dataset.seen = '';
  leaveBars();
  void shut(l);
  await nextFrame(); // the motion is on its way before the page is busy
  go();
}
/** The Shelf shows; `link` is the Cover of the Book the Visitor comes back from. */
export function shelfShown(link?: HTMLElement) {
  if (!link) return;
  const direct = waiting;
  waiting = undefined;
  if (direct)
    lay(make(direct.slug, link.querySelector('picture')!.cloneNode(true) as HTMLElement, direct.still, restOf(link)));
  const l = layer;
  if (!l || !(l.closing || direct)) return;
  l.link = link;
  link.style.visibility = 'hidden';
  if (direct) {
    l.stage.dataset.seen = '';
    return void shut(l);
  }
  const rest = restOf(link);
  // the page's own clock stands still while the Screens change, the motion does not
  const { startTime, playbackRate } = l.anims[0]!;
  if (Math.abs(rest.x - l.from.x) + Math.abs(rest.y - l.from.y) > 1) {
    l.from = rest;
    const was = l.anims;
    l.anims = l.parts(rest).map((p) => animate(l, p));
    for (const a of l.anims) Object.assign(a, { playbackRate, startTime });
    for (const a of was) a.cancel();
  }
  // the Shelf comes late in the motion: it fades in from when it is here
  const under = home();
  if (!under) return;
  const left = l.ms - (performance.now() - Number(startTime ?? performance.now()));
  l.anims.push(
    under.animate(
      [
        { opacity: 0, transform: 'scale(0.96)' },
        { opacity: 1, transform: 'none' },
      ],
      {
        duration: Math.max(260, left),
        easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
        fill: 'both',
      },
    ),
  );
}
