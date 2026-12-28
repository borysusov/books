import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepEarlyTaps, playEarlyTap, tapOnLift } from './shelf-early';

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
  vi.useFakeTimers();
  vi.stubGlobal('window', {});
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  vi.stubGlobal('document', { addEventListener: (_: string, f: typeof onClick) => (onClick = f) });
});
afterEach(() => {
  vi.useRealTimers();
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
