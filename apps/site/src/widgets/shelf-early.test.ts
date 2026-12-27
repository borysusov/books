import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buttonReady,
  keepEarlyTaps,
  playEarlyPress,
  playEarlyTap,
  PRESS_KEPT,
  tapOnLift,
  type ShelfEarly,
} from './shelf-early';

/** As much of an element as the early script reads. */
class FakeElement {
  attributes = new Set<string>();
  click = vi.fn();
  constructor(
    readonly matches: string,
    readonly parent?: FakeElement,
  ) {}
  closest(selector: string): FakeElement | null {
    return this.matches === selector ? this : (this.parent?.closest(selector) ?? null);
  }
  contains(other: FakeElement): boolean {
    return other === this || (!!other.parent && this.contains(other.parent));
  }
  toggleAttribute(name: string, on: boolean) {
    if (on) this.attributes.add(name);
    else this.attributes.delete(name);
  }
  removeAttribute = (name: string) => void this.attributes.delete(name);
  getAttribute = () => '/en/books/one';
}

const LINK = 'a[href]';
const BUTTON = 'button[aria-haspopup]';
let listeners: [string, (e: unknown) => void][];
let now: number;

beforeEach(() => {
  vi.useFakeTimers();
  listeners = [];
  now = 100;
  vi.stubGlobal('window', {});
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('document', {
    documentElement: {},
    addEventListener: (type: string, f: (e: unknown) => void) => listeners.push([type, f]),
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The Shelf's HTML with one Book, its ⓘ, the language menu's button above it, and the early script run. */
function page() {
  const ul = new FakeElement('ul') as FakeElement & { children: FakeElement[]; querySelector: () => FakeElement };
  const li = new FakeElement('li', ul);
  const cover = new FakeElement(LINK, li);
  ul.children = [li];
  ul.querySelector = () => cover;
  const info = new FakeElement(BUTTON, li);
  const menu = new FakeElement(BUTTON);
  keepEarlyTaps(ul as unknown as Element);
  const send = (type: string, target?: FakeElement) => {
    const event = { target, button: 0, timeStamp: now, preventDefault: vi.fn() };
    for (const [t, f] of listeners) if (t === type) f(event);
  };
  /** React has the button now: what `useEarlyPress` does in its two effects. */
  const hydrate = (b: FakeElement) => {
    buttonReady(b as unknown as HTMLElement);
    playEarlyPress(b as unknown as HTMLElement);
  };
  const state = (window as { __shelf?: ShelfEarly }).__shelf!;
  return { ul: ul as unknown as HTMLElement, li, cover, info, menu, send, hydrate, state };
}

describe('a press on ⓘ or the language menu before the page’s code has run (#431)', () => {
  it('is played once, when its button is ready; the picture in the button counts as the button', () => {
    const p = page();
    p.send('click', new FakeElement('svg', p.info));
    p.hydrate(p.menu);
    expect(p.menu.click).not.toHaveBeenCalled();
    p.hydrate(p.info);
    p.hydrate(p.info);
    expect(p.info.click).toHaveBeenCalledOnce();
  });

  it('only the last press is played', () => {
    const p = page();
    p.send('click', p.info);
    p.send('click', p.menu);
    p.hydrate(p.info);
    p.hydrate(p.menu);
    expect(p.info.click).not.toHaveBeenCalled();
    expect(p.menu.click).toHaveBeenCalledOnce();
  });

  it('a tap on a Cover after it opens only the Book', () => {
    const p = page();
    p.send('click', p.info);
    p.send('click', p.cover);
    p.hydrate(p.info);
    playEarlyTap(p.ul);
    expect(p.info.click).not.toHaveBeenCalled();
    expect(p.cover.click).toHaveBeenCalledOnce();
  });

  it('and after a tap on a Cover opens no Book', () => {
    const p = page();
    p.send('click', p.cover);
    p.send('click', p.info);
    p.hydrate(p.info);
    playEarlyTap(p.ul);
    expect(p.info.click).toHaveBeenCalledOnce();
    expect(p.cover.click).not.toHaveBeenCalled();
  });

  it.each(['click', 'keydown', 'scroll'])('is dropped by anything else done since: %s', (type) => {
    const p = page();
    p.send('click', p.info);
    p.send(type, new FakeElement('main'));
    p.hydrate(p.info);
    expect(p.info.click).not.toHaveBeenCalled();
  });

  it('is dropped once it has waited too long', () => {
    for (const [waited, times] of [
      [PRESS_KEPT, 1],
      [PRESS_KEPT + 1, 0],
    ] as const) {
      const p = page();
      p.send('click', p.info);
      now += waited;
      p.hydrate(p.info);
      expect(p.info.click).toHaveBeenCalledTimes(times);
    }
  });

  it('a press on a button that is ready is React’s own, also with another button still waiting', () => {
    const p = page();
    p.hydrate(p.info);
    p.send('click', p.info);
    expect(p.state.press).toBeUndefined();
    p.hydrate(p.info); // the Shelf shown again
    expect(p.info.click).not.toHaveBeenCalled();
  });

  it('without the early script (a Book screen opened directly) nothing is kept or made', () => {
    const b = new FakeElement(BUTTON) as unknown as HTMLElement;
    buttonReady(b);
    playEarlyPress(b);
    expect((window as { __shelf?: ShelfEarly }).__shelf).toBeUndefined();
  });
});

describe('a finger lifting from a Cover (#517)', () => {
  /** What the browser says of it: where it lifts, and whether it was a scroll by then. */
  const lift = (over: 'link' | 'elsewhere', init: object = {}) => {
    const link = new FakeElement('a');
    const picture = new FakeElement('img', link);
    Object.assign(document, { elementFromPoint: () => (over === 'link' ? picture : new FakeElement('main')) });
    const event = {
      target: picture,
      cancelable: true,
      touches: [],
      changedTouches: [{ clientX: 1, clientY: 1 }],
      preventDefault: vi.fn(),
      ...init,
    };
    tapOnLift(event as unknown as TouchEvent);
    return { clicks: link.click.mock.calls.length, own: event.preventDefault.mock.calls.length };
  };

  it('is a tap at once, and the browser sends no second one', () => {
    expect(lift('link')).toEqual({ clicks: 1, own: 1 });
  });

  it.each([
    ['the row scrolled under it', 'link', { cancelable: false }],
    ['it slid off the Cover', 'elsewhere', {}],
    ['another finger is still down', 'link', { touches: [{}] }],
    ['the early script has played it', 'link', { defaultPrevented: true }],
  ] as const)('is none when %s', (_, over, init) => {
    expect(lift(over, init)).toEqual({ clicks: 0, own: 0 });
  });
});
