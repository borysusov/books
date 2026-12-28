import { clickOnLift, watchPinch } from './back-button';
import { leaveBars, showBars } from './bar-colours';
import {
  animate,
  closing,
  copyOfStill,
  coverOf,
  drawLayer,
  firstPage,
  homePart,
  OPENING,
  placeAtRest,
  placeOf,
  type Look,
  type Motion,
  type Part,
  type Place,
} from './book-layer';
import { phoneView } from './phone';
import { glass } from './safari-bars';

// The Opening on a phone, and its way back. A layer of its own over both Screens, not a View Transition: Safari sizes that
// one's picture on the page's own thread, which a navigation holds up, so it stood still and then jumped. In order:
// 1. `openBook`: a tap. The layer lies over the Shelf, its Cover swings open on the spine, and Page 1 inside grows.
// 2. After COVERED_MS the Page hides the Shelf, and the Screens change under it.
// 3. `bookShown`: the Book screen is there. Once the motion is over too, the layer goes.
// 4. `closeBook`: the back button. The layer comes again with the Page as it lies, and the Screens change under it.
// 5. `shelfShown`: the Shelf is there, and says where the Cover lies. The Book closes onto it, and the layer goes.
// The back button works in the middle of 1 to 3 as well, and closes the Book from where it is.

/** The Page hides the Shelf from here on, ms from the start. */
const COVERED_MS = 420;
/** The Book screen has long been there by then, or never comes, ms. */
const SHOWN_MS = 8000;
/** The Shelf has, too: the closing Book waits for it so long, ms. */
const SHELF_MS = 3000;
/** Two frames: the back button shows the press before the page gets busy, ms. */
const PRESSED_MS = 32;
/** A tap comes this soon after the finger lifts, or never, ms. */
const TAP_MS = 300;
/** The longest a picture is waited for, ms: it comes over its placeholder then. */
const DECODE_MS = 250;

type Layer = ReturnType<typeof drawLayer> & {
  anims: Animation[];
  motion: Motion;
  /** Where the Book lies on the Shelf. */
  from: Place;
  closing: boolean;
  /** Its Cover's link on the Shelf, not shown while the layer has the Book. */
  link?: HTMLElement;
  /** Closes the Book: the Screen that shows says how. */
  goBack?: () => void;
  /** The back button was pressed before the Book screen came. */
  closeOnceShown?: boolean;
  /** Changes the Screens at COVERED_MS. */
  timer?: ReturnType<typeof setTimeout>;
};
/** The layer over the Screens, if there is one. */
let current: Layer | undefined;
/** The Cover of the Book opened last, for the way back. */
let lastOpened: { slug: string; cover: HTMLElement; at: Place } | undefined;
/** The closing layer, drawn unseen while the finger is still on the back button. */
let prepared: { slug: string; layer: Layer; decoded: Promise<unknown> } | undefined;
let prepareTimer: ReturnType<typeof setTimeout> | undefined;
/** After a direct visit there is no Cover to close: the Page waits here for the Shelf to bring it. */
let waitingForShelf: { still: HTMLElement } | undefined;
/** Tells the opening Book that its Screen is there. */
let onBookShown: ((screen: HTMLElement) => void) | undefined;

/** The layer is over the Screens. */
export const bookMoving = () => !!current;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const twoFrames = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
const until = async (yes: () => boolean, ms = Infinity) => {
  for (const t = performance.now(); !yes() && performance.now() - t < ms;) await twoFrames();
};
const picturesIn = (el: Element) =>
  Promise.race([Promise.allSettled(Array.from(el.querySelectorAll('img'), (i) => i.decode())), wait(DECODE_MS)]);

const newLayer = (cover: HTMLElement, still: HTMLElement, at: Place): Layer => ({
  ...drawLayer(cover, still, at),
  anims: [],
  motion: OPENING,
  from: at,
  closing: false,
});

/** `layer` lies over the Screens from now on. The browser's own Back or Forward shows its Screen at once. */
function put(layer: Layer) {
  removeLayer();
  current = layer;
  addEventListener('popstate', removeLayer);
}
function removeLayer() {
  const layer = current;
  current = undefined;
  removeEventListener('popstate', removeLayer);
  if (!layer) return;
  layer.goBack = undefined;
  if (layer.link) layer.link.style.visibility = '';
  clearTimeout(layer.timer);
  for (const a of layer.anims) a.cancel();
  layer.stage.remove();
  delete document.documentElement.dataset.bookOpens;
}
/** From now on the layer shows, and the Screens under it are its background. */
function show(layer: Layer) {
  document.documentElement.dataset.bookOpens = '';
  layer.stage.dataset.seen = '';
}
/** The Book itself has left its place on the Shelf. */
function takeFromShelf(layer: Layer, link: HTMLElement) {
  layer.link = link;
  link.style.visibility = 'hidden';
}

const home = () => document.querySelector('.home');
/** Runs `parts` by the layer's motion, in place of what ran before. */
function play(layer: Layer, parts: Part[]) {
  const before = layer.anims;
  layer.anims = parts.map((part) => animate(part, layer.motion));
  return () => before.forEach((a) => a.cancel());
}
function run(layer: Layer) {
  const shelf = home();
  play(layer, [...layer.parts(layer.from), ...(shelf?.checkVisibility() ? [homePart(shelf)] : [])])();
  return Promise.all(layer.anims.map((a) => a.finished));
}

/** Opens the Book of `link`; `changeScreens` runs under the Page. */
export async function openBook(slug: string, link: HTMLElement, book: Look, changeScreens: () => void) {
  removeLayer(); // the last Book, still closing
  cancelPreparedClosing();
  const cover = coverOf(link);
  const layer = newLayer(cover, firstPage(book), placeAtRest(link));
  put(layer);
  await picturesIn(cover); // which the Shelf has; Page 1 comes over its placeholder if it is late
  if (current !== layer) return;
  layer.from = placeOf(link); // now: the row may still glide
  takeFromShelf(layer, link);
  show(layer);
  const { spread, stops } = phoneView(book, glass());
  const first = stops[spread ? 2 : 1]; // the right one of a Spread, as PhoneBook
  const colours = first && book.bars[first.page]?.[first.part];
  if (colours) showBars(colours);
  const opened = run(layer);
  lastOpened = { slug, cover, at: placeAtRest(link) };

  // until the Screens change, going back only closes the same Book again
  layer.goBack = () => {
    clearTimeout(layer.timer);
    leaveBars();
    void close(layer);
  };
  layer.timer = setTimeout(() => {
    layer.goBack = () => (layer.closeOnceShown = true);
    changeScreens();
  }, COVERED_MS);
  listenToBack(layer);

  const screenIn = new Promise<void>((done) => {
    onBookShown = (screen) => void picturesIn(screen).then(() => done());
  });
  // or the Screen never comes: whatever is there instead has to show
  await Promise.all([opened, Promise.race([screenIn, wait(SHOWN_MS)])]).catch(() => {});
  if (current !== layer || layer.closing) return;
  delete document.documentElement.dataset.bookOpens;
  await twoFrames();
  if (current !== layer || layer.closing) return;
  const { goBack } = layer;
  removeLayer();
  layer.goBack = goBack; // a finger still on this button goes back as it lifts
}
function listenToBack(layer: Layer) {
  const { back } = layer;
  back.addEventListener('touchstart', watchPinch, { passive: true });
  back.addEventListener('touchmove', watchPinch, { passive: true });
  back.addEventListener('touchend', clickOnLift);
  back.addEventListener('click', () => {
    if (layer.closing) return;
    back.dataset.pressed = ''; // it was taken, also where the Book screen has yet to come
    layer.goBack?.();
  });
}

/** The Book screen is there, under the layer; `goBack` closes the Book. */
export function bookShown(screen: HTMLElement, goBack: () => void) {
  waitingForShelf = undefined;
  onBookShown?.(screen);
  if (!current) return;
  current.goBack = goBack;
  if (current.closeOnceShown) goBack();
}

/** Runs the layer back onto its place on the Shelf, or where that was, from wherever it is. */
async function close(layer: Layer) {
  const { anims, motion } = layer;
  const t = Number(anims[0]?.currentTime ?? motion.ms) / motion.ms;
  layer.motion = closing(anims.length ? motion.moment(Math.min(1, t)) : 1);
  layer.closing = true;
  layer.stage.dataset.closing = '';
  if (layer.link) layer.from = placeAtRest(layer.link);
  void run(layer).catch(() => {});
  const gone = () => current !== layer;
  await until(() => gone() || layer.anims.every((a) => a.playState === 'finished'));
  if (gone()) return;
  await until(() => gone() || !!layer.link, SHELF_MS); // the Shelf comes late on a slow phone
  if (gone()) return;
  if (layer.link) layer.link.style.visibility = '';
  layer.stage.dataset.landed = ''; // one shadow takes the other's place in the same frame
  await twoFrames();
  if (!gone()) removeLayer();
}

/** A finger is on the back button: the closing Book is made ready, once the button shows it. */
export function pressBack(slug: string, still: HTMLElement) {
  cancelPreparedClosing();
  prepareTimer = setTimeout(() => prepareClosing(slug, still), PRESSED_MS);
}
/** The finger lifts: a tap comes right after it, or never. */
export function releaseBack() {
  clearTimeout(prepareTimer);
  prepareTimer = setTimeout(cancelPreparedClosing, TAP_MS);
}
/** The finger went elsewhere: what it had made ready goes. */
export function cancelPreparedClosing() {
  clearTimeout(prepareTimer);
  prepared?.layer.stage.remove();
  prepared = undefined;
}
function prepareClosing(slug: string, still: HTMLElement) {
  if (current || lastOpened?.slug !== slug) return;
  cancelPreparedClosing();
  const page = copyOfStill(still);
  prepared = { slug, layer: newLayer(lastOpened.cover, page, lastOpened.at), decoded: picturesIn(page) };
}

/** Closes the open Book, `still` its Page as it lies; `changeScreens` runs under it. */
export async function closeBook(slug: string, still: HTMLElement, changeScreens: () => void) {
  if (current?.closing || waitingForShelf) return; // pressed twice
  if (!current) {
    if (prepared?.slug !== slug) prepareClosing(slug, still);
    if (!prepared) return closeOnceShelfShows(still, changeScreens);
    const { layer, decoded } = prepared;
    prepared = undefined;
    layer.closing = true;
    put(layer);
    await decoded;
    if (current !== layer) return;
  }
  const layer = current!;
  if (layer.link) layer.link.style.visibility = ''; // of the Shelf left; the one to come brings its own
  layer.link = undefined;
  show(layer);
  leaveBars();
  void close(layer);
  await twoFrames(); // the motion is on its way before the page is busy
  changeScreens();
}
async function closeOnceShelfShows(still: HTMLElement, changeScreens: () => void) {
  const own = (waitingForShelf = { still: copyOfStill(still) });
  setTimeout(() => {
    if (waitingForShelf === own) waitingForShelf = undefined; // no Shelf came: the button works again
  }, SHELF_MS);
  await picturesIn(own.still);
  changeScreens();
}

/** The Shelf shows; `link` is the Cover of the Book the Visitor comes back from. */
export function shelfShown(link: HTMLElement) {
  const direct = waitingForShelf;
  waitingForShelf = undefined;
  if (direct) {
    const layer = newLayer(coverOf(link), direct.still, placeAtRest(link));
    put(layer);
    takeFromShelf(layer, link);
    layer.stage.dataset.seen = '';
    return void close(layer);
  }
  if (!current?.closing) return;
  takeFromShelf(current, link);
  aimAt(current, placeAtRest(link));
  fadeShelfIn(current);
}
/** The Shelf has the Cover elsewhere: the closing Book goes there from now on, in the time it has left. */
function aimAt(layer: Layer, place: Place) {
  if (Math.abs(place.x - layer.from.x) + Math.abs(place.y - layer.from.y) <= 1) return;
  layer.from = place;
  // the page's own clock stands still while the Screens change, the motion does not
  const { startTime, playbackRate } = layer.anims[0]!;
  const cancelBefore = play(layer, layer.parts(place));
  for (const a of layer.anims) Object.assign(a, { playbackRate, startTime });
  cancelBefore();
}
/** The Shelf comes late in the motion: it fades in from when it is here. */
function fadeShelfIn(layer: Layer) {
  const shelf = home();
  if (!shelf) return;
  const now = performance.now();
  const left = layer.motion.ms - (now - Number(layer.anims[0]!.startTime ?? now));
  const fade = shelf.animate(
    [
      { opacity: 0, transform: 'scale(0.96)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: Math.max(260, left), easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)', fill: 'both' },
  );
  layer.anims.push(fade);
}
