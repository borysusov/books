import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepEarlyTaps, playEarlyTap, rise, tapOnLift } from './shelf-early';

/** As much of an element as the early script reads. */
class FakeElement {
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
  getAttribute = () => '/en/books/one';
}

let onClick: (e: unknown) => void;

beforeEach(() => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  vi.stubGlobal('document', { addEventListener: (_: string, f: typeof onClick) => (onClick = f) });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('a tap on a Cover before the site’s code has run opens its Book once the code is there', () => {
  const ul = new FakeElement('ul');
  const cover = new FakeElement('a[href]', ul);
  const list = Object.assign(ul, { querySelector: () => cover }) as unknown as HTMLElement;
  keepEarlyTaps(list);
  const event = { target: cover, button: 0, preventDefault: vi.fn() };
  onClick(event);
  expect(event.preventDefault).toHaveBeenCalledOnce();
  playEarlyTap(list);
  playEarlyTap(list);
  expect(cover.click).toHaveBeenCalledOnce();
});

describe('the Covers’ entrance', () => {
  /** The Shelf's list with one Cover, whose picture `comes`; its animations have run for so long, ms. */
  const shelf = (comes: Promise<void>, ...ran: number[]) => {
    const home = ran.map((currentTime) => ({ currentTime, finished: Promise.resolve() }));
    const list = {
      querySelectorAll: () => [{ getBoundingClientRect: () => ({ left: 0 }), decode: () => comes }],
      parentElement: { getAnimations: () => home },
      removeAttribute: vi.fn(),
    };
    return { list, times: () => home.map((a) => a.currentTime), over: rise(list as unknown as Element) };
  };
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 1280);
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => queueMicrotask(f));
    vi.stubGlobal('document', { addEventListener: (_: string, parsed: () => void) => parsed() });
  });

  it('waits for their pictures, then begins at once', async () => {
    let comes!: () => void;
    const { list, times, over } = shelf(new Promise((yes) => (comes = yes)), 200, 200);
    await new Promise(setImmediate);
    expect(times()).toEqual([200, 200]);
    comes();
    await over;
    expect(times()).toEqual([1000, 1000]);
    expect(list.removeAttribute).toHaveBeenCalledWith('data-rise');
  });

  it('begins without a picture that fails, and never again once it has begun by itself', async () => {
    const { times, over } = shelf(Promise.reject(new Error('no picture')), 200, 1300);
    await over;
    expect(times()).toEqual([1000, 1300]);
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
