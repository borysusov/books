// PageCurl, the curl's React interface, as its hosts (the Book viewer) use it: it takes and reports
// Pages shown (0 = the Cover, the page count = the End card), and an "open at" prop jumps it in place (#327).
// Here rather than in packages/page-curl, as react-dom is the site's. No browser in Node: the shared fake one stands in.
import { createElement, act, createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetched, FakeElement, installBrowser, page, renderers } from './testing/fake-browser';

vi.mock('three', async (actual) =>
  (await import('./testing/fake-browser')).threeWithoutGpu(await actual<Record<string, unknown>>()),
);

installBrowser();
const { createRoot } = await import('react-dom/client');
const { PageCurl } = await import('@books/page-curl/react');
type Handle = import('@books/page-curl/react').PageCurlHandle;

const book = (n: number) => Array.from({ length: n }, (_, i) => `/page-${i}.webp`);

let root: ReturnType<typeof createRoot>;
let host: FakeElement;
beforeEach(() => {
  host = new FakeElement('div');
  page().appendChild(host);
  root = createRoot(host as unknown as HTMLElement);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

/** Renders the curl, as a host does, with `props` over a Spread of `pages` Pages. */
const show = (props: Record<string, unknown>) => act(async () => root.render(createElement(PageCurl, props as never)));

const last = (f: ReturnType<typeof vi.fn>) => f.mock.calls.at(-1)?.[0];

describe('PageCurl speaks in Pages shown (#327)', () => {
  it('opens at a number of Pages shown and reports Pages shown, the End card counting as the page count', async () => {
    const pages = book(9); // a Spread: 0, 2, 4, 6, 8 and the End card at 9
    const onPageChange = vi.fn();

    await show({ pages, layout: 'spread', openAt: 9, onPageChange });

    // the End card: 9 Pages shown, not the 5 Sheets turned
    await vi.waitFor(() => expect(onPageChange).toHaveBeenCalled());
    expect(last(onPageChange)).toBe(9);
  });

  it('reports a Turn in Pages shown', async () => {
    const pages = book(9);
    const onPageChange = vi.fn();
    const ref = createRef<Handle>();

    await show({ pages, layout: 'spread', openAt: 4, onPageChange, ref });
    await vi.waitFor(() => expect(onPageChange).toHaveBeenCalled());
    expect(last(onPageChange)).toBe(4);

    await act(async () => ref.current!.next());
    expect(last(onPageChange)).toBe(6); // the next Spread: 6 Pages shown, not 3 Sheets turned

    await act(async () => ref.current!.prev());
    expect(last(onPageChange)).toBe(4);
  });
});

describe('PageCurl: a jump in place when "open at" changes (#327)', () => {
  it('jumps to the new Pages shown with no remount, no reload and no animation', async () => {
    const pages = book(9);
    const onPageChange = vi.fn();
    const onTurning = vi.fn();
    const ref = createRef<Handle>();
    const props = { pages, layout: 'spread', onPageChange, onTurning, ref };

    await show({ ...props, openAt: 0 });
    await vi.waitFor(() => expect(onPageChange).toHaveBeenCalled());
    expect(last(onPageChange)).toBe(0);
    const made = renderers.length;
    const loaded = fetched.length;
    const canvas = host.querySelector('canvas');
    onTurning.mockClear();

    await show({ ...props, openAt: 4 }); // the same props but "open at"

    expect(renderers).toHaveLength(made); // no new viewer
    expect(fetched).toHaveLength(loaded); // the Pages are not loaded again
    expect(canvas).toBeTruthy();
    expect(host.querySelector('canvas')).toBe(canvas); // the same canvas in the same box
    expect(onTurning).not.toHaveBeenCalledWith(true); // no Sheet moved: it jumped

    // it stands at 4 Pages shown: the next Turn shows 6
    await act(async () => ref.current!.next());
    expect(last(onPageChange)).toBe(6);
  });
});

describe('PageCurl: another Book in place (one WebGL context for all)', () => {
  it('opens at its own place in the same canvas, and tells when it shows', async () => {
    const told: unknown[] = [];
    const props = {
      aspect: 0.75,
      layout: 'spread',
      onPageChange: (n: number) => told.push(n),
      onReady: () => told.push('ready'),
    };
    await show({ ...props, pages: book(9), openAt: 4 });
    await vi.waitFor(() => expect(told).toEqual([4, 'ready']));
    const canvas = host.querySelector('canvas');
    const made = renderers.length;

    await show({ ...props, pages: book(5), openAt: 2 });
    await vi.waitFor(() => expect(told).toEqual([4, 'ready', 2, 'ready']));
    expect(host.querySelector('canvas')).toBe(canvas);
    expect(renderers).toHaveLength(made);
  });
});
