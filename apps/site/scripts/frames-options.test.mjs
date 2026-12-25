import { describe, expect, it } from 'vitest';
import { nameless, options, turns, withoutSlugs } from './frames-options.mjs';

describe('options', () => {
  it('measures every motion against origin/main, as before, without --first-visits (#421)', () => {
    expect(options([])).toEqual({ base: 'origin/main', firstVisits: undefined, server: false });
    expect(options(['fc9433a'])).toEqual({ base: 'fc9433a', firstVisits: undefined, server: false });
  });

  it('takes the number of first visits, at every size and tap or at one of each (#421)', () => {
    expect(options(['--first-visits', '24'])).toEqual({
      base: 'origin/main',
      firstVisits: { runs: 24, sizes: ['desktop', 'phone'], taps: [500, 3000] },
      server: false,
    });
    expect(options(['fc9433a', '--first-visits', '24', '--size', 'phone', '--tap', '0.5'])).toEqual({
      base: 'fc9433a',
      firstVisits: { runs: 24, sizes: ['phone'], taps: [500] },
      server: false,
    });
  });

  it('measures the release build, and the server build only when asked, in both kinds of check (#467)', () => {
    expect(options(['--server'])).toEqual({ base: 'origin/main', firstVisits: undefined, server: true });
    expect(options(['fc9433a', '--first-visits', '24', '--server'])).toMatchObject({ base: 'fc9433a', server: true });
    expect(options(['--first-visits', '24']).server).toBe(false);
  });

  it.each([
    [['--first-visits', '0']],
    [['--first-visits', 'many']],
    [['--first-visits', '24', '--size', 'tablet']],
    [['--first-visits', '24', '--tap', '1']],
    [['--size', 'phone']],
    [['--tap', '3']],
    [['main', 'other']],
    [['--first-visit', '24']],
  ])('refuses %j', (argv) => {
    expect(() => options(argv)).toThrow();
  });
});

describe('turns', () => {
  it('gives both builds every run, and the first one alternates (#421)', () => {
    expect([...turns(3)]).toEqual([
      { run: 1, side: 'before' },
      { run: 1, side: 'after' },
      { run: 2, side: 'after' },
      { run: 2, side: 'before' },
      { run: 3, side: 'before' },
      { run: 3, side: 'after' },
    ]);
  });
});

describe('nameless', () => {
  it('takes a real Book’s slug and Title out of a browser error, and keeps where it was thrown (#421)', () => {
    const at = '    at cold (file:///Users/someone/dev/books/apps/site/scripts/frames-check.mjs:260:13)';
    const error = [
      `Error: no box for locator('.shelf a[href$="/books/a-real-slug"]').first() on http://localhost/en/books/a-real-slug?page=2`,
      'Call log:',
      '  - locator resolved to <a aria-label="A real Title" href="/en/books/a-real-slug">A real Title</a>',
      at,
    ].join('\n');
    expect(nameless(error)).toBe(
      `Error: no box for locator('.shelf a[href$="/books/…"]').first() on http://localhost/en/books/…?page=2\n${at}`,
    );
  });
});

describe('withoutSlugs', () => {
  it('takes the real Books’ slugs out of a build’s errors, wherever they stand, and keeps the rest (#467)', () => {
    const error = [
      `Error: ENOSPC: no space left on device, copyfile '/store/public/books/a-slug/ab12-800.avif' -> '/dev/books/apps/site/out/books/a-slug/ab12-800.avif'`,
      'Error occurred prerendering page "/en/books/a-slug-two"',
      'Book a-slug has no Cover',
    ].join('\n');
    expect(withoutSlugs(error, ['a-slug', 'a-slug-two'])).toBe(
      [
        `Error: ENOSPC: no space left on device, copyfile '/store/public/books/…/ab12-800.avif' -> '/dev/books/apps/site/out/books/…/ab12-800.avif'`,
        'Error occurred prerendering page "/en/books/…"',
        'Book … has no Cover',
      ].join('\n'),
    );
  });
});
