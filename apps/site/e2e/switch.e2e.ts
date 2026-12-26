import { expect, test, type Page } from './test';
import en from '../messages/en.json' with { type: 'json' };
import { E2E_CONTACT } from '../playwright.config';
import { endonyms } from '../src/i18n/routing';
import { counter, visit } from './book';
import { closedBook } from './closed-book';
import { afterPause, landed, liesStill, pressAt, readCube, wheelSwipe } from './cube';
import { endStep, hasEndpaper, stepAt, steps, stored } from './stored';

// The placeholder Books from `features/books/scripts/seed.ts`, in Shelf order, in the real Books' shapes
// (`features/books/shapes.json`, #272): each a Cover and its Preview, all Spreads;
// placeholder-two has no Belarusian Translated title, the others have one; placeholder-three's Pages are landscape.
const titles = ['Книга-заглушка', 'Кніга-заглушка', 'Ещё одна заглушка'];
const one = '/en/books/placeholder-one';
const two = '/en/books/placeholder-two';
const three = '/en/books/placeholder-three';
// Switches and Turns are instant (reduced motion) unless a test is about the animation: CI renders WebGL in software.
test.use({ reducedMotion: 'reduce' });
test.beforeEach(({ page }) => readCube(page));

const dots = (page: Page) => page.getByRole('navigation', { name: en.Book.books }).getByRole('button');
const heading = (page: Page) => page.getByRole('heading', { level: 1 }).locator('visible=true');

/**
 * The cube's turn (in quarter turns) every animation frame, or null while there is no cube: until a cube has come and
 * gone, or for `ms` if none comes. Not a fixed window: under CI's load a drag can take longer than any window (#193).
 */
const sampleTurn = (page: Page, ms: number) =>
  page.evaluate(
    (ms) =>
      new Promise<(number | null)[]>((done) => {
        const turns: (number | null)[] = [];
        const t0 = performance.now();
        const frame = () => {
          const turn = window.cubeTurn();
          turns.push(turn);
          const seen = turns.some((t) => t !== null);
          if (seen ? turn === null : performance.now() - t0 > ms) done(turns);
          else requestAnimationFrame(frame);
        };
        frame();
      }),
    ms,
  );

for (const [width, height] of [
  [390, 844],
  [1280, 800],
  [1440, 860],
] as const)
  for (const opened of [false, true])
    test(`at ${width}×${height} the Titles, ‹ n / m › and the dots never blink in a Switch between ${opened ? 'open' : 'closed'} Books @film`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await visit(page, one);
      if (opened)
        for (const key of ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowUp']) {
          await page.keyboard.press(key);
          await (key === 'ArrowRight' ? expect(counter(page)).toContainText('2 /') : landed(page));
          // a Switch in the middle of a Turn keeps CI's software WebGL on both Books: its cube stayed over 20 s (#380)
          await liesStill(page);
        }
      else await liesStill(page);
      // over a large closed Book they have faded by then
      const fades = () => document.getAnimations().filter((a) => a instanceof CSSTransition).length;
      await expect.poll(() => page.evaluate(fades)).toBe(0);
      const seen = page.evaluate(
        () =>
          new Promise<string[]>((done) => {
            const looks = new Set<string>();
            let after = 0;
            const frame = () => {
              const look = ['.book-titles', '.book-turns', '.book-turns button', '.book-counter', '.book-dots'].map(
                (s) => {
                  const el = [...document.querySelectorAll(s)].find((e) => e.checkVisibility());
                  if (!el) return `${s} gone`;
                  const { opacity, visibility, backgroundColor } = getComputedStyle(el);
                  return `${s} ${opacity} ${visibility} ${backgroundColor} ${Math.round(el.getBoundingClientRect().y)}`;
                },
              );
              looks.add(look.join(', '));
              if (document.querySelector('.cube')) after = 1;
              else if (after) after++;
              if (after > 30) done([...looks]);
              else requestAnimationFrame(frame);
            };
            frame();
          }),
      );
      await page.keyboard.press('ArrowDown');
      expect(await seen).toHaveLength(1); // one look from the first frame to half a second after the last
    });

test("after a Turn the Book's side of the cube is drawn again before a Switch, not in the middle of it @film", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await visit(page, one);
  const side = page.locator('.cube-face').first();
  const pictures = () => side.locator('img').evaluateAll((all) => all.map((i) => (i as HTMLImageElement).currentSrc));
  await expect(page.locator('.cube-face')).toHaveCount(3, { timeout: 20_000 });
  const before = await pictures();
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText('2 /');
  await expect.poll(pictures).not.toEqual(before);
  await expect(page.locator('.cube')).toHaveCount(0); // no Switch asked for it
  await expect(side).toHaveCSS('opacity', '0'); // nor does it stay, seen or not, over the Book
  const ready = await pictures();
  await page.keyboard.press('ArrowDown');
  await landed(page);
  expect(await pictures()).toEqual(ready);
});

test('Book dots: one button per Book in Shelf order, named with its Title, at least 44×44; a tap Switches to it @release', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await visit(page, one);
  await expect(dots(page)).toHaveText(['', '', '']);
  for (const [i, dot] of (await dots(page).all()).entries()) {
    await expect(dot).toHaveAccessibleName(titles[i]!);
    await expect(dot).toHaveAttribute('aria-current', i === 0 ? 'true' : 'false');
    const box = (await dot.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
  await dots(page).nth(2).click();
  await expect(page).toHaveURL('/en/books/placeholder-three');
  await expect(heading(page)).toHaveText(titles[2]!);
  await expect(page).toHaveTitle(titles[2]!);
  await expect(counter(page)).toContainText(stepAt(1, three));
  await expect(dots(page).nth(2)).toHaveAttribute('aria-current', 'true');
  await expect(dots(page).nth(0)).toHaveAttribute('aria-current', 'false');
});

/** The URL, the page title, the printed Title, the counter and the Book dots all say Book `i` (0: the first). */
const onBook = async (page: Page, i: number) => {
  const path = [one, two, three][i]!;
  await expect(page).toHaveURL(path);
  await expect(page).toHaveTitle(titles[i]!);
  await expect(heading(page)).toHaveText(titles[i]!);
  await expect(counter(page)).toContainText(stepAt(1, path));
  for (const [n, dot] of (await dots(page).all()).entries())
    await expect(dot).toHaveAttribute('aria-current', n === i ? 'true' : 'false');
  await landed(page);
};

test('↓/↑ Switch endlessly: down through the Books and from the last to the first, up from the first to the last (#406) @keep', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await visit(page, one);
  for (const i of [1, 2, 0]) {
    await page.keyboard.press('ArrowDown');
    await onBook(page, i);
  }
  for (const i of [2, 1]) {
    await page.keyboard.press('ArrowUp');
    await onBook(page, i);
  }
});

test('the new Title is announced @release', async ({ page }) => {
  await visit(page, one);
  await page.keyboard.press('ArrowDown');
  const titleRows = page.locator('.book-titles');
  await expect(titleRows).toHaveAttribute('aria-live', 'polite');
  await expect(titleRows.getByRole('heading')).toHaveText(titles[1]!);
  await expect(titleRows.getByRole('heading')).toHaveAttribute('lang', 'be');
  await expect(titleRows).toContainText('Placeholder Book 2');
  await expect(titleRows).toContainText('In Belarusian');
});

test('a Switch replaces the history entry: Back returns to the home screen; the language switcher keeps the new Book, and replaces the entry too @release', async ({
  page,
}) => {
  await page.goto('/en');
  await page.getByRole('link', { name: titles[0] }).click();
  await expect(counter(page)).toContainText('2 /'); // the Cover Turned by itself (#161)
  await page.keyboard.press('ArrowDown');
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await page.getByRole('button', { name: /: / }).click();
  await page.getByRole('menuitem', { name: endonyms.pl, exact: true }).click();
  await expect(page).toHaveURL('/pl/books/placeholder-two');
  await expect(heading(page)).toHaveText(titles[1]!);
  await page.goBack();
  // the language change navigates nowhere (#188): Back is the home screen, in the language picked
  await expect(page).toHaveURL('/pl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
});

test('each Book reopens on its Page for this tab; a fresh visit starts at the Cover @keep', async ({ page }) => {
  await visit(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(2, one));
  await page.keyboard.press('ArrowDown');
  await expect(counter(page)).toContainText(stepAt(1, two)); // never opened: on its Cover, though the first one is open (#426)
  await landed(page);
  for (const n of [2, 3]) {
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(n, two));
  }
  await page.keyboard.press('ArrowUp');
  await expect(heading(page)).toHaveText(titles[0]!);
  await expect(counter(page)).toContainText(stepAt(2, one));
  await page.keyboard.press('ArrowDown');
  await expect(heading(page)).toHaveText(titles[1]!);
  await expect(counter(page)).toContainText(stepAt(3, two));
  await visit(page, one);
});

/**
 * What a Book loads ahead of a Switch to it, by the names of its stored images: every picture its face can show from
 * where it was left, so its Cover, first Spread and Back cover, and its End card's Pastedown (#425, #426).
 */
const ahead = (book: string) => {
  const { cover, pages, backCover, pastedown } = stored(book);
  const images = [cover, ...pages.slice(0, 2), backCover, pastedown].flatMap((image) => (image ? [image.hash] : []));
  return [...new Set(images)].sort(); // a Pastedown may be one of the Pages
};
/** Each image the page has asked for, once per copy, by the Book's slug: the image's stored name. */
const imagesOf = (urls: Iterable<string>, book: string) =>
  [...urls]
    .flatMap((url) => new URL(url).pathname.match(/^\/books\/([^/]+)\/(\w+)-\d+\.\w+$/)?.slice(1, 3) ?? [])
    .flatMap((v, i, all) => (i % 2 === 0 && v === book.split('/').at(-1) ? [all[i + 1]!] : []))
    .sort();

test('the Switch is a cube of static faces: the canvas hides, the faces show blur placeholders, the incoming face is the remembered Page @release', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await visit(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(2, one), { timeout: 20_000 });
  const canvas = page.locator('.book-view canvas');
  const turns = sampleTurn(page, 1500);
  await page.keyboard.press('ArrowDown');
  const cube = page.locator('.cube');
  await expect(cube).toBeVisible();
  await expect(canvas).toBeHidden();
  // the right Page of the Spread
  const outgoing = await cube.locator('[data-face=from] img').last().getAttribute('src');
  for (const img of await cube.locator('img').all())
    await expect(img).toHaveCSS('background-image', /^url\("data:image\/webp;base64,/);
  // the cube turned through the in-between angles and came to rest a quarter turn on
  const seen = (await turns).filter((t) => t !== null);
  expect(seen.some((t) => t > 0.05 && t < 0.95)).toBe(true);
  expect(seen.at(-1)).toBe(1);
  await expect(cube).toBeHidden({ timeout: 20_000 });
  await expect(canvas).toBeVisible();
  await expect(counter(page)).toContainText(stepAt(1, two)); // never opened: on its Cover (#426)

  await page.keyboard.press('ArrowUp');
  await expect(cube.locator('[data-face=to] img').last()).toHaveAttribute('src', outgoing!);
  await expect(counter(page)).toContainText(stepAt(2, one), { timeout: 20_000 });
});

/**
 * Every frame of the next Switch until its cube has gone: the cube's turn, and whether the incoming face shows a Book
 * with every picture of it in (else its blur placeholder shows).
 */
const sampleFace = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ turn: number; face: boolean }[]>((done) => {
        const seen: { turn: number; face: boolean }[] = [];
        const frame = () => {
          const cube = document.querySelector<HTMLElement>('.cube');
          if (cube) {
            const pictures = [...cube.querySelectorAll<HTMLImageElement>('[data-face=to] img')];
            seen.push({
              turn: window.cubeTurn()!,
              face: pictures.length > 0 && pictures.every((i) => i.complete && i.naturalWidth > 0),
            });
          }
          if (seen.length && !cube) done(seen);
          else requestAnimationFrame(frame);
        };
        frame();
      }),
  );

for (const [how, from, to, key, dir] of [
  ['down from the last Book', three, one, 'ArrowDown', 1],
  ['up from the first Book', one, three, 'ArrowUp', -1],
] as const) {
  test(`${how} the cube turns on the same way, the prefetched Book on it from its first frame with no blur (#406) @release`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const loaded = new Set<string>();
    page.on('requestfinished', (r) => {
      loaded.add(r.url());
    });
    await visit(page, from);
    await expect.poll(() => imagesOf(loaded, to)).toEqual(ahead(to));
    const sampled = sampleFace(page);
    await page.keyboard.press(key);
    const seen = await sampled;
    expect(seen.filter((s) => !s.face)).toEqual([]);
    expect(Math.min(...seen.map((s) => s.turn * dir))).toBeGreaterThanOrEqual(0); // never back through the Books between
    expect(seen.some((s) => s.turn * dir > 0.05 && s.turn * dir < 0.95)).toBe(true);
    await expect(page).toHaveURL(to);
  });
}

// #253: in Belarusian placeholder-two has no Translated title row, placeholder-three one, as the real Books. The cube's faces are fitted in the Book's box
// from the start of the Switch, so a box that changed by then makes the Book jump once the cube is gone. Heights come from
// the real layout, so no unit test has this (#489).
test("between Books with different Title rows the Book's box stays the same after a Switch, both ways @release", async ({
  page,
}) => {
  const box = () =>
    page.locator('.book-view').evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
  await visit(page, '/be/books/placeholder-two');
  const before = await box();
  for (const key of ['ArrowDown', 'ArrowUp']) {
    await page.keyboard.press(key);
    await landed(page);
    expect(await box()).toEqual(before);
  }
});

test('reduced motion: a Switch is an instant change @release', async ({ page }) => {
  await visit(page, one);
  const turns = sampleTurn(page, 1000);
  await page.keyboard.press('ArrowDown');
  expect((await turns).filter((t) => t !== null && t !== 0 && Math.abs(t) !== 1)).toEqual([]);
  await expect(page).toHaveURL('/en/books/placeholder-two');
});

test('after a Switch the End card e-mail names the new Book @release', async ({ page }) => {
  await visit(page, one);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(counter(page)).toContainText(stepAt(1, three));
  await landed(page);
  for (let n = 2; n <= endStep(three); n++) await page.keyboard.press('ArrowRight');
  const subject = encodeURIComponent(en.Book.contactSubject.replace('{title}', titles[2]!));
  await expect(page.getByRole('link', { name: en.Book.contact })).toHaveAttribute(
    'href',
    `mailto:${E2E_CONTACT}?subject=${subject}`,
  );
});

/** Every animation frame while the cube of the next Switch turns: is a control of the viewer's End card (under the hidden canvas) visible? */
const endControlsDuringSwitch = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<boolean[]>((done) => {
        const seen: boolean[] = [];
        const t0 = performance.now();
        const frame = () => {
          if (document.querySelector('.cube')) {
            const controls = [...document.querySelectorAll('.book-view .end-card :is(a, button)')];
            seen.push(controls.some((c) => c.checkVisibility({ visibilityProperty: true })));
          }
          // until a cube has come and gone, not a fixed window (#193)
          if (seen.length ? document.querySelector('.cube') : performance.now() - t0 < 10_000)
            requestAnimationFrame(frame);
          else done(seen);
        };
        frame();
      }),
  );

test('no End card control shows while the cube turns, either way (#226); on the End card its link and copy icon show @release', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await visit(page, one);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  for (const key of ['ArrowDown', 'ArrowUp']) {
    const seen = endControlsDuringSwitch(page);
    await page.keyboard.press(key);
    expect((await seen).length).toBeGreaterThan(0);
    expect(await seen).not.toContain(true);
    await landed(page);
  }
  for (let n = 2; n <= endStep(one); n++) {
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(n, one));
  }
  await expect(page.locator('.book-view').getByRole('link', { name: en.Book.contact })).toBeVisible();
});

const cube = (page: Page) => page.locator('.cube');
const turnNow = (page: Page) => page.evaluate(() => window.cubeTurn());

/**
 * Where the pictures on the cube's two faces are on screen (CSS px, as the browser lays them out with their 3D
 * transforms): what a visitor sees, not the angle the code sets.
 */
const faces = (page: Page) =>
  page.evaluate(() => {
    const rect = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height };
    };
    return { from: rect('.cube [data-face=from] img'), to: rect('.cube [data-face=to] img') };
  });

/**
 * The gap on screen between two closed Books on the cube at `turn`, CSS px: the cube is as high as the screen, each Book
 * `margin` short of its edges (#426), seen from 2.26 heights away, as the curl's camera.
 */
const edgeGap = (turn: number, margin: number, height: number) => {
  const half = height / 2;
  /** Where the point `y` below a face's middle shows, with the face `quarters` on. */
  const seen = (y: number, quarters: number) => {
    const [sin, cos] = [Math.sin((quarters * Math.PI) / 2), Math.cos((quarters * Math.PI) / 2)];
    const depth = y * sin + half * cos - half;
    return ((y * cos - half * sin) * 2.26 * height) / (2.26 * height - depth);
  };
  return seen(margin - half, turn - 1) - seen(half - margin, turn);
};

/** A vertical drag on the Book from height `from` to `to` (fractions of its box), held still before release: no flick. */
const swipe = async (page: Page, from: number, to: number) => {
  const move = await pressAt(page, 0.5, from);
  await move(0.5, to);
  await page.waitForTimeout(300); // holding still is part of the input: the release is not a flick
  await move(0.5, to, 1);
  await page.mouse.up();
};

test('a vertical drag Switches: the cube follows the finger, a short drag springs back, past the threshold the next Book comes up @keep', async ({
  page,
}) => {
  test.slow(); // animated Switches in CI's software WebGL
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await visit(page, one);
  const lying = await closedBook(page);
  const move = await pressAt(page, 0.5, 0.8);
  await move(0.5, 0.65); // up by 0.15 of the box: the next Book starts to come up from below
  await expect.poll(() => turnNow(page)).toBeGreaterThan(0.1);
  expect(await turnNow(page)).toBeLessThan(0.2);
  await expect(cube(page).locator('[data-face=to] img')).toBeVisible();
  // on screen, not just in the angle: the Book tilts towards the viewer, the next one shows as a strip right below it
  const f = await faces(page);
  expect(f.from.top).toBeLessThan(lying.y);
  expect(f.to.height).toBeGreaterThan(10);
  expect(
    Math.abs(f.to.top - f.from.bottom - edgeGap((await turnNow(page))!, lying.y, page.viewportSize()!.height)),
  ).toBeLessThan(2);
  await page.waitForTimeout(300); // holding still: not a flick
  await move(0.5, 0.65, 1);
  await page.mouse.up();
  await landed(page);
  await expect(page).toHaveURL(one);

  await swipe(page, 0.8, 0.3);
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await expect(heading(page)).toHaveText(titles[1]!);
  await landed(page);
  await expect(counter(page)).toContainText(stepAt(1, two));
});

/** One vertical trackpad gesture with its momentum tail: `n` wheel events of `dy` px. */
const trackpad = (page: Page, dy: number, n = 12, t0?: number) =>
  wheelSwipe(
    page,
    Array.from({ length: n }, () => [0, dy] as const),
    t0,
  );

/** A trackpad gesture that is a new one. */
const newSwipe = (page: Page, dy: number) => trackpad(page, dy, 12, afterPause());

test('a vertical wheel gesture Switches exactly one Book, its momentum ignored; a horizontal one Turns @keep', async ({
  page,
}) => {
  await visit(page, one);
  await trackpad(page, 30);
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await expect(heading(page)).toHaveText(titles[1]!);
  await expect(counter(page)).toContainText(stepAt(1, two));
  await trackpad(page, -30); // a new gesture, up
  await expect(page).toHaveURL(one);
  await expect(counter(page)).toContainText(stepAt(1, one));
  await landed(page);
  await wheelSwipe(page, [[60, 0]], afterPause()); // a new one: the last one's momentum is still vertical (#426)
  await expect(counter(page)).toContainText(stepAt(2, one));
  await expect(page).toHaveURL(one);
});

/** The middle of an element, CSS px. */
const middle = async (page: Page, selector: string) => {
  const b = (await page.locator(selector).locator('visible=true').boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

// #391: cancelled, so the browser does not pull the page too
test('a vertical wheel gesture anywhere on the Book screen is cancelled and Switches one Book @release', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await visit(page, one);
  const cancelled = await page.evaluateHandle(() => {
    const seen: boolean[] = [];
    window.addEventListener('wheel', (e) => seen.push(e.defaultPrevented));
    return seen;
  });
  let down = true;
  for (const place of ['.book-view', '.book-bar', '.book-titles', '.book-turns', '.book-dots', '.book-view']) {
    const { x, y } = await middle(page, place);
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, down ? 60 : -60);
    await expect(page, place).toHaveURL(down ? two : one);
    await landed(page);
    down = !down;
  }
  expect(await cancelled.jsonValue()).toEqual(Array(6).fill(true));
});

test('a long description scrolls inside the Book info by wheel, and nothing Switches (#391) @release', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await visit(page, one);
  await page.getByRole('button', { name: en.Book.info }).click();
  const info = page.getByRole('dialog');
  await info
    .locator('.book-description p')
    .first()
    .evaluate((p) => (p.textContent = `${p.textContent} `.repeat(100)));
  const { x, y } = await middle(page, '[role=dialog]');
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => info.evaluate((e) => e.scrollTop)).toBeGreaterThan(100);
  await expect(page).toHaveURL(one);
});

test.describe('by touch', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 1366 } });

  // the browser sends `pointercancel` when it takes a finger for a pan of the page
  test('a vertical swipe beside the Book, on the bars, on the cube and on the Book info’s veil never pans the page (#391) @release', async ({
    page,
  }) => {
    test.slow(); // 16–19 s of the default 30 s on CI, more on a slow machine (#380)
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await visit(page, one);
    const taken = await page.evaluateHandle(() => {
      const seen: string[] = [];
      window.addEventListener('pointercancel', (e) => seen.push((e.target as Element).outerHTML.slice(0, 80)));
      return seen;
    });
    const cdp = await page.context().newCDPSession(page);
    const swipeAt = async ({ x, y }: { x: number; y: number }) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (const dy of [20, 40, 60, 80])
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + dy }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    // the veil round the Book info: a tap closes it, a swipe does not
    const veil = { x: 100, y: 600 };
    const info = page.getByRole('dialog');
    await page.getByRole('button', { name: en.Book.info }).click();
    await expect(info).toBeVisible();
    await page.touchscreen.tap(veil.x, veil.y);
    await expect(info).toBeHidden();
    await page.getByRole('button', { name: en.Book.info }).click();
    await expect(info).toBeVisible();
    await swipeAt(veil);
    await expect(info).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(info).toBeHidden();
    for (const place of ['.book-bar', '.book-titles', '.book-turns', '.book-dots'])
      await swipeAt(await middle(page, place));
    const book = await middle(page, '.book-view');
    // a mouse drag holds the cube, the viewer hidden, while the finger swipes
    const move = await pressAt(page, 0.5, 0.8);
    await move(0.5, 0.65);
    await expect(cube(page)).toBeVisible();
    await swipeAt(book);
    await expect(cube(page)).toBeVisible();
    await page.mouse.up();
    expect(await taken.jsonValue()).toEqual([]);
  });
});

// #291: the second Switch starts the frame the first settles, before the viewer of the Book in between has its canvas
for (const [how, twice] of [
  [
    'wheel',
    async (page: Page) => {
      await trackpad(page, -30, 3, Date.now() / 1000 - 0.5); // the second one comes after a pause
      await expect(cube(page)).toBeVisible();
      await trackpad(page, -30, 3);
    },
  ],
  [
    '↑ keys',
    async (page: Page) => {
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
    },
  ],
] as const) {
  test(`two Switches back to back by ${how} never blank the Book; the last Book asked for shows (#291) @film`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await visit(page, '/en/books/placeholder-three');
    // every frame until the cube is gone and the last Book asked for shows: the narrowest Book on a face that shows, or the
    // visible canvas's width. Not until two cubes have gone: both Switches may share one
    const widths = page.evaluate(
      ([path, title]) =>
        new Promise<number[]>((done) => {
          const widths: number[] = [];
          const frame = () => {
            const cube = document.querySelector('.cube');
            const faces = cube
              ? [...cube.querySelectorAll<HTMLElement>('.cube-face')]
                  .filter((f) => getComputedStyle(f).opacity === '1')
                  .map((f) => f.querySelector('.face-board, .face-cover')!)
              : [...document.querySelectorAll('.book-view')].filter((v) =>
                  v.checkVisibility({ visibilityProperty: true }),
                );
            widths.push(faces.length ? Math.min(...faces.map((f) => f.getBoundingClientRect().width)) : 0);
            const views = [...document.querySelectorAll('.book-view')];
            const shows = views.some((v) => v.checkVisibility({ visibilityProperty: true }));
            const heading = [...document.querySelectorAll('h1')].find((h) => h.checkVisibility())?.textContent;
            if (!cube && shows && location.pathname === path && heading === title) done(widths);
            else requestAnimationFrame(frame);
          };
          frame();
        }),
      [one, titles[0]] as const,
    );
    await twice(page);
    expect(Math.min(...(await widths))).toBeGreaterThan(100);
    await expect(page).toHaveURL(one);
    await expect(heading(page)).toHaveText(titles[0]!);
    await landed(page);
  });
}

test('a Switch also works from the End card, by drag and by wheel @release', async ({ page }) => {
  await visit(page, one);
  for (let n = 2; n <= endStep(one); n++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('.end-card:visible')).toBeVisible();
  await swipe(page, 0.8, 0.3);
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.end-card:visible')).toBeVisible(); // reopens on the End card
  await trackpad(page, 30);
  await expect(page).toHaveURL('/en/books/placeholder-two');
});

test('reduced motion: a swipe is an instant change, the cube never follows the finger @release', async ({ page }) => {
  await visit(page, one);
  const turns = sampleTurn(page, 1500);
  await swipe(page, 0.8, 0.3);
  expect((await turns).filter((t) => t !== null && t !== 0 && Math.abs(t) !== 1)).toEqual([]);
  await expect(page).toHaveURL('/en/books/placeholder-two');
});

type Box = { x: number; y: number; w: number; h: number };
/**
 * Runs `act` (a Switch) and returns what the swap looks like: each Page box (or blank half, or End card) on the
 * incoming cube face in its last frame, and the same boxes in the viewer's first frame after it (the Page box the
 * viewer places its End card on, and the left half beside it in a Spread). `end`: the face showed the End card, and
 * `looks` is how that card and the viewer's are drawn;
 * `seeThrough`: its left half was the last Page seen through its Sheet.
 */
const sampleSwap = async (page: Page, act: () => Promise<unknown>) => {
  const sampled = page.evaluate(
    () =>
      new Promise<{ cube: Box[]; end: boolean; seeThrough: boolean; viewer: Box[]; looks: string[][] }>(
        (done, fail) => {
          /** An End card's white card and every word and control on it (#458). */
          const pieces = (card: Element) => [
            ...card.querySelectorAll('.end-text, .end-text :is(h2, p, .end-invite, .end-line > *, .end-copy, svg)'),
          ];
          /** An End card's art, fonts and colours (#424). */
          const look = (card: Element) => {
            const art = card.querySelector<HTMLImageElement>('.end-pastedown');
            return [
              art ? `${art.srcset} ${getComputedStyle(art).objectFit}` : 'no art',
              ...pieces(card).map((e) => {
                const { fontFamily, fontSize, fontWeight, color, backgroundColor } = getComputedStyle(e);
                return [e.localName, fontFamily, fontSize, fontWeight, color, backgroundColor].join(' ');
              }),
            ];
          };
          let onCube: string[] = [];
          const box = (r: DOMRect) => ({ x: r.x, y: r.y, w: r.width, h: r.height });
          let cube: Box[] = [];
          let end = false;
          let seeThrough = false;
          const t0 = performance.now();
          const frame = () => {
            const face = document.querySelector('.cube [data-face=to] .cube-page');
            if (face) {
              // a picture's own box: `Picture` wraps it in a span with none (#425)
              cube = [...face.children].map((c) =>
                box((c.matches('.contents') ? c.querySelector('img')! : c).getBoundingClientRect()),
              );
              const texts = pieces(face);
              end = texts.length > 0;
              if (end) {
                cube.push(...texts.map((e) => box(e.getBoundingClientRect())));
                onCube = look(face);
              }
              seeThrough = !!face.querySelector('.see-through img');
            }
            const view = [...document.querySelectorAll('.book-view')].find((v) =>
              v.checkVisibility({ visibilityProperty: true }),
            );
            if (cube.length && !face && view) {
              const p = box(view.querySelector('.end-card')!.parentElement!.getBoundingClientRect());
              const c = view.getBoundingClientRect();
              const spread = Math.abs(p.x - (c.x + c.width / 2)) < 1;
              const viewer = spread ? [{ ...p, x: p.x - p.w }, p] : [p];
              if (end) viewer.push(...pieces(view).map((e) => box(e.getBoundingClientRect())));
              const looks = end ? [onCube, look(view.querySelector('.end-card')!)] : [];
              return done({ cube, end, seeThrough, viewer, looks });
            }
            if (performance.now() - t0 > 20_000) return fail(new Error('no swap'));
            requestAnimationFrame(frame);
          };
          frame();
        },
      ),
  );
  await act();
  return sampled;
};

/** A Switch by `act` swaps the cube for the viewer with every box within 1 px; the face showed the End card or not. */
const expectSeamlessSwap = async (page: Page, act: () => Promise<unknown>, end: boolean) => {
  const s = await sampleSwap(page, act);
  expect(s.end).toBe(end);
  if (end) expect(s.looks[0]).toEqual(s.looks[1]);
  const [a, b] = [s.cube, s.viewer];
  expect(a.length).toBe(b.length);
  a.forEach((r, i) => {
    for (const k of ['x', 'y', 'w', 'h'] as const)
      expect(
        Math.abs(r[k] - b[i]![k]),
        `box ${i} ${k}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`,
      ).toBeLessThanOrEqual(1);
  });
  return s;
};

for (const [width, height] of [
  [390, 844],
  [1280, 800],
] as const) {
  test(`at ${width}×${height} the cube's last frame lays out the Book exactly as the viewer's first: Page, Spread, End card; wheel, swipe and dots @release`, async ({
    page,
  }) => {
    test.slow(); // animated Switches in CI's software WebGL
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    /** The counter at step `n`, from its first digit: "12 / 13" (the End card on a phone) also contains "2 / 13". */
    const total = steps(two, width > height ? 'spread' : 'page');
    const at = (n: number) => new RegExp(`^${n} / ${total}`);
    await visit(page, two);
    const wide = width > height; // Spreads on a wide screen, Pages on a phone
    const sheets = endStep(two, wide ? 'spread' : 'page') - 1;
    // one at a time: a key during a Turn is dropped
    for (let i = 2; i <= sheets; i++) {
      await page.keyboard.press('ArrowRight');
      await expect(counter(page)).toHaveText(at(i), { timeout: 20_000 });
    }
    await page.keyboard.press('ArrowRight');
    const atEnd = () =>
      expect(page.locator('.book-counter')).toHaveText(`${sheets + 1} / ${total}${en.Book.endTitle}`, {
        timeout: 20_000,
      });
    await atEnd();
    await expect(page.locator('.book-view .end-pastedown')).toHaveCount(1); // in once the Book lies still (#424)
    await page.keyboard.press('ArrowDown');
    await landed(page);
    await expect(counter(page)).toHaveText(/^1 \//); // never opened: on its Cover (#426)
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toHaveText(at(2), { timeout: 20_000 });
    await liesStill(page);

    // onto the End card, by wheel
    const s = await expectSeamlessSwap(page, () => newSwipe(page, -30), true);
    expect(s.seeThrough).toBe(wide && !hasEndpaper(two)); // in a Spread the last Sheet has no back Page of its own
    await atEnd();
    // onto a Page, by swipe
    await expectSeamlessSwap(page, () => swipe(page, 0.8, 0.3), false);
    await expect(counter(page)).toHaveText(at(2), { timeout: 20_000 });
    // onto the End card, by Book dot
    await expectSeamlessSwap(page, () => dots(page).nth(1).dispatchEvent('click'), true);
    await atEnd();
    // onto a Spread (a Page on a phone) in the middle of the Book
    await page.keyboard.press('ArrowLeft');
    await expect(counter(page)).toHaveText(at(sheets), { timeout: 20_000 });
    await page.keyboard.press('ArrowDown');
    await landed(page);
    await expect(counter(page)).toHaveText(at(2));
    await expectSeamlessSwap(page, () => newSwipe(page, -30), false);
  });
}
