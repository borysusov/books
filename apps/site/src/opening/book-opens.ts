import { clickOnLift, watchPinch } from './back-button';
import { fadeBars, leaveBars, takeBars } from './bar-colours';
import {
  animate,
  CLOSING,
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
} from './book-layer';
import { watchEarlyTurns } from './early-turns';
import { phoneView } from './phone';
import { glass } from './safari-bars';

// The Opening on a phone, and its way back. A layer of its own over both Screens, not a View Transition: Safari sizes that
// one's picture on the page's own thread, which a navigation holds up, so it stood still and then jumped. In order:
// 1. `prepareBook`: the Shelf lies idle. The Book's layer is painted, unseen, so that a tap only has to move it.
// 2. `openBook`: a tap. The Cover swings open on the spine, and Page 1 inside grows. Then the Screens change under it.
// 3. `bookShown`: the Book screen is there, and the layer goes.
// 4. `closeBook`: the back button. The Screens change.
// 5. `shelfShown`: the Shelf is there, under a layer with the Page as it lay. The Book closes onto its Cover.
// The back button works in the middle of 2 too: the movement runs backwards.

type Layer = ReturnType<typeof drawLayer> & {
  /** Its Cover's link on the Shelf, not shown while the layer has the Book. */
  link: HTMLElement;
  anims: Animation[];
  /** The back button was pressed: the Book closes, or will as soon as its Screen is there. */
  goingBack?: boolean;
  /** The Turn asked for on the Page before its Screen is there. */
  asked?: 1 | -1;
  /** What the Book screen does with a press on the layer, once it is there. */
  screen?: Pressed;
};
/** `goBack` closes the Book, `turn` Turns its Page as soon as it can. */
export type Pressed = { goBack: () => void; turn: (dir: 1 | -1) => void };
/** The layer over the Screens, if there is one. */
let current: Layer | undefined;
/** The layers of the Shelf's Books, by slug, each painted ahead. */
const prepared = new Map<string, Layer>();
/** The Page the Visitor goes back from, until the Shelf is there. */
let leaving: HTMLElement | undefined;
/** Resolves as the current layer goes, by a call of `layerGoes`. */
let layerGone: Promise<void>;
let layerGoes: () => void;

/** Resolves once no layer is over the Screens. */
export async function bookGone() {
  while (current) await layerGone;
}

const picturesIn = (el: Element) => Promise.allSettled(Array.from(el.querySelectorAll('img'), (img) => img.decode()));

const newLayer = (link: HTMLElement, still: HTMLElement): Layer => ({
  ...drawLayer(coverOf(link), still, placeAtRest(link)),
  link,
  anims: [],
});

/**
 * Paints the layer of the Book of `link` ahead of a tap, as it looks a quarter into the movement: a browser is slow to
 * paint something for the first time, and a new one builds GPU programs for it.
 */
export function prepareBook(slug: string, link: HTMLElement, book: Look) {
  prepared.get(slug)?.stage.remove();
  const layer = newLayer(link, firstPage(book));
  layer.anims = layer.parts(placeAtRest(link)).map((part) => animate(part, OPENING));
  for (const pose of layer.anims) {
    pose.pause();
    pose.currentTime = OPENING.ms / 4;
  }
  prepared.set(slug, layer);
}
/** The Shelf goes, or its size changes. */
export function forgetPrepared() {
  for (const { stage } of prepared.values()) stage.remove();
  prepared.clear();
}

/** `layer` lies over the Screens from now on, and its Book has left its place on the Shelf. */
function put(layer: Layer) {
  removeLayer();
  current = layer;
  layerGone = new Promise((resolve) => (layerGoes = resolve));
  layer.link.style.visibility = 'hidden';
  layer.stage.dataset.seen = '';
  document.documentElement.dataset.bookOpens = '';
  addEventListener('popstate', landed); // the browser's own Back or Forward shows its Screen at once
}
function removeLayer() {
  if (!current) return;
  const { link, anims, stage } = current;
  current = undefined;
  removeEventListener('popstate', landed);
  link.style.visibility = '';
  for (const a of anims) a.cancel();
  stage.remove();
  delete document.documentElement.dataset.bookOpens;
  layerGoes();
}
/** The Book lies on the Shelf again. */
function landed() {
  removeLayer();
  leaveBars();
}

const nextFrame = () => new Promise(requestAnimationFrame);

/**
 * Runs `motion` of the layer, and of the home screen behind it; resolves once it is over. Its first frame is painted
 * before it starts: Safari takes up to 0.1 s for that, and its clock would run meanwhile, so the Book would leap.
 */
async function move(layer: Layer, motion: Motion) {
  for (const a of layer.anims) a.cancel();
  const parts = [...layer.parts(placeOf(layer.link)), homePart(document.querySelector('.home')!)];
  layer.anims = parts.map((part) => animate(part, motion));
  for (const a of layer.anims) a.pause();
  await nextFrame();
  await nextFrame();
  if (current !== layer) return;
  for (const a of layer.anims) a.play();
  await Promise.allSettled(layer.anims.map((a) => a.finished));
}

/** Opens the Book of `link`; `changeScreens` runs once its Page has the whole screen. */
export async function openBook(slug: string, link: HTMLElement, book: Look, changeScreens: () => void) {
  const layer = prepared.get(slug) ?? newLayer(link, firstPage(book));
  prepared.delete(slug);
  put(layer);
  listenToBack(layer);
  watchEarlyTurns(layer.frame, (dir) => {
    layer.asked = dir;
    layer.screen?.turn(dir);
  });
  const { spread, stops } = phoneView(book, glass());
  const first = stops[spread ? 2 : 1]; // the right one of a Spread, as PhoneBook
  takeBars(first && book.bars[first.page]?.[first.part]);
  await move(layer, OPENING);
  if (current !== layer) return;
  if (layer.goingBack) landed();
  else changeScreens();
}
function listenToBack(layer: Layer) {
  const { back } = layer;
  back.addEventListener('touchstart', watchPinch, { passive: true });
  back.addEventListener('touchmove', watchPinch, { passive: true });
  back.addEventListener('touchend', clickOnLift);
  back.addEventListener('click', () => {
    if (layer.goingBack) return;
    layer.goingBack = true;
    back.dataset.pressed = '';
    if (layer.screen) return layer.screen.goBack();
    if (layer.anims.every((a) => a.playState === 'finished')) return; // the Screens change: `bookShown` closes it
    fadeBars();
    for (const a of layer.anims) a.reverse();
  });
}

/** The Book screen is there, under the layer, which goes once the same pictures show there. */
export async function bookShown(screen: HTMLElement, { goBack, turn }: Pressed) {
  leaving = undefined;
  const layer = current;
  if (!layer) return;
  layer.screen = {
    goBack: () => {
      removeLayer();
      goBack();
    },
    turn,
  };
  if (layer.goingBack) return layer.screen.goBack();
  if (layer.asked) turn(layer.asked);
  await picturesIn(screen);
  if (current === layer) removeLayer();
}

/** Closes the open Book, `still` its Page as it lies: `changeScreens` brings the Shelf. */
export function closeBook(still: HTMLElement, changeScreens: () => void) {
  if (leaving) return; // pressed twice
  leaving = copyOfStill(still);
  changeScreens();
}
/** The Book closes, and the Shelf is not there yet. */
export const bookLeaves = () => !!leaving;

/** The Shelf shows; `link` is the Cover of the Book the Visitor comes back from, which closes onto it. */
export async function shelfShown(link: HTMLElement) {
  if (!leaving) return; // by the browser's own Back
  const layer = newLayer(link, leaving);
  leaving = undefined;
  layer.stage.dataset.closing = '';
  put(layer);
  takeBars();
  fadeBars();
  await Promise.all([move(layer, CLOSING), picturesIn(link)]);
  if (current === layer) landed();
}
