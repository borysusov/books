import { expect, test, type Page } from './test';
import en from '../messages/en.json' with { type: 'json' };
import { E2E_CONTACT } from '../playwright.config';
import { endonyms } from '../src/i18n/routing';
import { closedPlaces } from './closed-book';
import { endStep, stepAt, steps, stored } from './stored';

// The placeholder Books from `features/books/scripts/seed.ts`, in Shelf order, in the real Books' shapes
// (`features/books/shapes.json`, #272): each a Cover and its Preview, all Spreads;
// placeholder-two has no Belarusian Translated title, the others have one; placeholder-three's Pages are landscape.
const titles = ['Книга-заглушка', 'Кніга-заглушка', 'Ещё одна заглушка'];
const one = '/en/books/placeholder-one';
const two = '/en/books/placeholder-two';
const three = '/en/books/placeholder-three';
// Switches and Turns are instant (reduced motion) unless a test is about the animation: CI renders WebGL in software.
test.use({ reducedMotion: 'reduce' });

// `:visible`: Next keeps the previous Screen mounted but hidden (React Activity) after a client navigation
const counter = (page: Page) => page.locator('.book-counter:visible');
const dots = (page: Page) => page.getByRole('navigation', { name: en.Book.books }).getByRole('button');
const heading = (page: Page) => page.getByRole('heading', { level: 1 }).locator('visible=true');

/** The viewer has the Book a Switch went to: the cube is gone. The counter shows the new Book before that (#220). */
const landed = (page: Page) => expect(page.locator('.cube')).toBeHidden({ timeout: 20_000 });

const open = async (page: Page, path: string) => {
  await page.goto(path);
  // the viewer reports once its pages are in; the first Book of a run takes CI's software WebGL more than 5 s (#190, #193)
  await expect(counter(page)).toContainText('1 /', { timeout: 15_000 });
};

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
          const cube = document.querySelector<HTMLElement>('.cube');
          turns.push(cube ? Number(cube.style.getPropertyValue('--turn')) : null);
          const seen = turns.some((t) => t !== null);
          if (seen ? !cube : performance.now() - t0 > ms) done(turns);
          else requestAnimationFrame(frame);
        };
        frame();
      }),
    ms,
  );

test('Book dots: one button per Book in Shelf order, named with its Title, at least 44×44; a tap Switches to it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, one);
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

test('↓/↑ Switch endlessly: down through the Books and from the last to the first, up from the first to the last (#406)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, one);
  for (const i of [1, 2, 0]) {
    await page.keyboard.press('ArrowDown');
    await onBook(page, i);
  }
  for (const i of [2, 1]) {
    await page.keyboard.press('ArrowUp');
    await onBook(page, i);
  }
});

for (const [how, up, down] of [
  ['wheel', (page: Page) => newSwipe(page, -30), (page: Page) => newSwipe(page, 30)],
  ['vertical swipe', (page: Page) => swipe(page, 0.3, 0.8), (page: Page) => swipe(page, 0.8, 0.3)],
] as const) {
  test(`${how}: up from the first Book Switches to the last, down from the last to the first (#406)`, async ({
    page,
  }) => {
    test.slow(); // a swipe in CI's software WebGL takes ~6 s on a slow machine
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, one);
    await up(page);
    await onBook(page, 2);
    await down(page);
    await onBook(page, 0);
  });
}

test('the new Title is announced', async ({ page }) => {
  await open(page, one);
  await page.keyboard.press('ArrowDown');
  const titleRows = page.locator('.book-titles');
  await expect(titleRows).toHaveAttribute('aria-live', 'polite');
  await expect(titleRows.getByRole('heading')).toHaveText(titles[1]!);
  await expect(titleRows.getByRole('heading')).toHaveAttribute('lang', 'be');
  await expect(titleRows).toContainText('Placeholder Book 2');
  await expect(titleRows).toContainText('In Belarusian');
});

test('a Switch replaces the history entry: Back returns to the home screen; the language switcher keeps the new Book, and replaces the entry too', async ({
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

test('each Book reopens on its Page for this tab; a fresh visit starts at the Cover', async ({ page }) => {
  await open(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(2, one));
  await page.keyboard.press('ArrowDown');
  await expect(counter(page)).toContainText(stepAt(2, two)); // left open, so the closed Book arrives open (#390)
  await landed(page);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(3, two));
  await page.keyboard.press('ArrowUp');
  await expect(heading(page)).toHaveText(titles[0]!);
  await expect(counter(page)).toContainText(stepAt(2, one));
  await page.keyboard.press('ArrowDown');
  await expect(heading(page)).toHaveText(titles[1]!);
  await expect(counter(page)).toContainText(stepAt(3, two));
  await open(page, one);
});

// #195: an opening from the Shelf always starts the Book over; a Switch back or a language switch keeps its place
const endCard = (page: Page) => page.locator('.end-card:visible');
/** Opens the first Book from the Shelf (the Cover Turns by itself onto Page 1, #161), then Turns `turns` more. */
const fromShelf = async (page: Page, turns: number) => {
  await page.goto('/en');
  await page.getByRole('link', { name: titles[0] }).click();
  await expect(counter(page)).toContainText(stepAt(2, one));
  for (let i = 0; i < turns; i++) await page.keyboard.press('ArrowRight');
};

test('End card → Switch → Switch back shows the End card', async ({ page }) => {
  await fromShelf(page, endStep(one) - 2);
  await expect(endCard(page)).toHaveAttribute('aria-hidden', 'false');
  await page.keyboard.press('ArrowDown');
  await expect(heading(page)).toHaveText(titles[1]!);
  await page.keyboard.press('ArrowUp');
  await expect(heading(page)).toHaveText(titles[0]!);
  await expect(endCard(page)).toHaveAttribute('aria-hidden', 'false');
});

test('the Cover and first Spread of the neighbouring Books prefetch; the rest of a Book loads after the Switch', async ({
  page,
}) => {
  const requested = new Map<string, Set<string>>();
  page.on('request', (r) => {
    const slug = new URL(r.url()).pathname.match(/^\/books\/([^/]+)\//)?.[1];
    if (slug) requested.set(slug, (requested.get(slug) ?? new Set()).add(r.url()));
  });
  const count = (slug: string) => requested.get(slug)?.size ?? 0;
  await open(page, one);
  await expect.poll(() => count('placeholder-two')).toBe(3);
  await expect.poll(() => count('placeholder-three')).toBe(3); // the last Book is before the first (#406)
  await page.waitForTimeout(500);
  expect(count('placeholder-two')).toBe(3);
  expect(count('placeholder-three')).toBe(3);
  await page.keyboard.press('ArrowDown');
  await expect(counter(page)).toContainText(stepAt(1, two));
  // the Cover and its Preview: the counter shows the Book before the viewer has asked for them all
  await expect.poll(() => count('placeholder-two')).toBe(1 + stored(two).pages.length);
  expect(count('placeholder-three')).toBe(3); // still a neighbour
});

test('the Switch is a cube of static faces: the canvas hides, the faces show blur placeholders, the incoming face is the remembered Page', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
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
  await expect(cube).toBeHidden({ timeout: 20_000 });
  await expect(canvas).toBeVisible();
  await expect(counter(page)).toContainText(stepAt(2, two)); // arrived open (#390)

  await page.keyboard.press('ArrowUp');
  await expect(cube.locator('[data-face=to] img').last()).toHaveAttribute('src', outgoing!);
  await expect(counter(page)).toContainText(stepAt(2, one), { timeout: 20_000 });
});

test('during a Switch the counter shows the new Book from the key press on, and never blanks (#220)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(2, one), { timeout: 20_000 });
  // every frame from the key press until the curl has taken over from the cube: the visible counter's numbers
  const seen = page.evaluate(
    () =>
      new Promise<string[]>((done) => {
        const texts: string[] = [];
        let cubeSeen = false;
        const frame = () => {
          const shown = [...document.querySelectorAll('.book-counter')].find((c) => c.checkVisibility());
          texts.push(shown?.querySelector('[aria-hidden]')?.textContent ?? '');
          cubeSeen ||= !!document.querySelector('.cube');
          if (cubeSeen && !document.querySelector('.cube')) done(texts);
          else requestAnimationFrame(frame);
        };
        frame();
      }),
  );
  await page.keyboard.press('ArrowDown');
  const texts = await seen;
  // the first frame may be before the key lands; left open, so the closed Book arrives open (#390)
  expect([...new Set(texts.slice(1))]).toEqual([stepAt(2, two)]);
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
              turn: Number(cube.style.getPropertyValue('--turn')),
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
  test(`${how} the cube turns on the same way, the prefetched Book on it from its first frame with no blur (#406)`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const loaded = new Set<string>();
    page.on('requestfinished', (r) => {
      if (r.url().includes(`/${to.split('/').at(-1)}/`)) loaded.add(r.url());
    });
    await open(page, from);
    await expect.poll(() => loaded.size).toBe(3); // the Cover and the first Spread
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
// from the start of the Switch, so a box that changed by then makes the Book jump once the cube is gone.
test("between Books with different Title rows the Book's box stays the same after a Switch, both ways", async ({
  page,
}) => {
  const box = () =>
    page.locator('.book-view').evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
  await open(page, '/be/books/placeholder-two');
  const before = await box();
  for (const key of ['ArrowDown', 'ArrowUp']) {
    await page.keyboard.press(key);
    await landed(page);
    expect(await box()).toEqual(before);
  }
});

test('reduced motion: a Switch is an instant change', async ({ page }) => {
  await open(page, one);
  const turns = sampleTurn(page, 1000);
  await page.keyboard.press('ArrowDown');
  expect((await turns).filter((t) => t !== null && t !== 0 && t !== 1)).toEqual([]);
  await expect(page).toHaveURL('/en/books/placeholder-two');
});

test('during a Switch the Turn keys and buttons wait: the hidden Book does not Turn', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.cube')).toBeVisible();
  await expect(page.getByRole('button', { name: en.Book.next })).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.cube')).toBeHidden({ timeout: 20_000 });
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.cube')).toBeHidden({ timeout: 20_000 });
  await expect(heading(page)).toHaveText(titles[0]!);
  await expect(counter(page)).toContainText(stepAt(1, one));
});

test('after a Switch the End card e-mail names the new Book', async ({ page }) => {
  await open(page, one);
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

test('no End card control shows while the cube turns, either way (#226); on the End card its button shows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, one);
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
/** The cube's turn now (quarter turns), or null while there is no cube. */
const turnNow = (page: Page) =>
  page.evaluate(() => {
    const c = document.querySelector<HTMLElement>('.cube');
    return c ? Number(c.style.getPropertyValue('--turn')) : null;
  });

/**
 * Where the cube's faces are on screen (CSS px, as the browser lays them out with their 3D transforms): what a
 * visitor sees, not the `--turn` the code sets.
 */
const faces = (page: Page) =>
  page.evaluate(() => {
    const rect = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, height: r.height };
    };
    return { cube: rect('.cube'), from: rect('.cube [data-face=from] img'), to: rect('.cube [data-face=to] img') };
  });

/** Press the mouse on the Book at (x, y), fractions of its box; returns a mover to other points of that box. */
const pressAt = async (page: Page, x: number, y: number) => {
  const b = (await page.locator('.book-view:visible').boundingBox())!;
  const at = (x: number, y: number) => [b.x + b.width * x, b.y + b.height * y] as const;
  await page.mouse.move(...at(x, y));
  await page.mouse.down();
  // few steps: each waits for a frame, ~1 s in CI's software WebGL (#276)
  return (x: number, y: number, steps = 3) => page.mouse.move(...at(x, y), { steps });
};

/** A vertical drag on the Book from height `from` to `to` (fractions of its box), held still before release: no flick. */
const swipe = async (page: Page, from: number, to: number) => {
  const move = await pressAt(page, 0.5, from);
  await move(0.5, to);
  await page.waitForTimeout(300); // holding still is part of the input: the release is not a flick
  await move(0.5, to, 1);
  await page.mouse.up();
};

test('a vertical drag Switches: the cube follows the finger, a short drag springs back, past the threshold the next Book comes up', async ({
  page,
}) => {
  test.slow(); // animated Switches in CI's software WebGL
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page, one);
  const move = await pressAt(page, 0.5, 0.8);
  await move(0.5, 0.65); // up by 0.15 of the box: the next Book starts to come up from below
  await expect.poll(() => turnNow(page)).toBeGreaterThan(0.1);
  expect(await turnNow(page)).toBeLessThan(0.2);
  await expect(cube(page).locator('[data-face=to] img')).toBeVisible();
  // on screen, not just in --turn: the Book tilts towards the viewer, the next one shows as a strip right below it
  const f = await faces(page);
  expect(f.from.top).toBeLessThan(f.cube.top);
  expect(f.to.height).toBeGreaterThan(10);
  expect(Math.abs(f.to.top - f.from.bottom)).toBeLessThan(2);
  await page.waitForTimeout(300); // holding still: not a flick
  await move(0.5, 0.65, 1);
  await page.mouse.up();
  await expect(cube(page)).toBeHidden({ timeout: 20_000 });
  await expect(page).toHaveURL(one);

  await swipe(page, 0.8, 0.3);
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await expect(heading(page)).toHaveText(titles[1]!);
  await expect(cube(page)).toBeHidden({ timeout: 20_000 });
  await expect(counter(page)).toContainText(stepAt(1, two));
});

test('a diagonal drag keeps the axis it started with until release', async ({ page }) => {
  test.slow(); // four drags in CI's software WebGL: ~18 s alone, past 30 s when the file runs in parallel
  await open(page, one);
  // starts horizontal: a Turn gesture, the vertical part does not Switch
  let move = await pressAt(page, 0.6, 0.5);
  await move(0.75, 0.5, 4);
  await move(0.75, 0.05);
  await page.mouse.up();
  await expect(cube(page)).toHaveCount(0);
  await expect(page).toHaveURL(one);
  await expect(counter(page)).toContainText(stepAt(1, one));
  // starts vertical: a Switch, the horizontal part does not Turn
  move = await pressAt(page, 0.5, 0.8);
  await move(0.5, 0.65, 4);
  await move(0.05, 0.3);
  await page.mouse.up();
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await page.keyboard.press('ArrowUp');
  await expect(counter(page)).toContainText(stepAt(1, one)); // the first Book did not Turn
});

/**
 * One trackpad gesture with its momentum tail over the Book: `n` wheel events 16 ms apart, as a trackpad stamps them.
 * Through CDP with explicit timestamps: `page.mouse.wheel` stamps each event when it is sent, and under load (the next
 * Book loading) its gaps grow past the idle time and the tail would look like new gestures. Over `.book-main`: the viewer
 * hides during a Switch, and waiting for it would hold a gesture until the cube is gone. Stamped from `t0` (s); Chrome
 * holds an event stamped in the future until then.
 */
const trackpad = async (page: Page, dy: number, n = 12, t0 = Date.now() / 1000) => {
  const b = (await page.locator('.book-main:visible').boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  for (let i = 0; i < n; i++) {
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: b.x + b.width / 2,
      y: b.y + b.height / 2,
      deltaX: 0,
      deltaY: dy,
      timestamp: t0 + i * 0.016,
    });
  }
  await cdp.detach();
};

/** A trackpad gesture stamped well after any before it: sooner, the same way, it would count as the last one's momentum. */
const newSwipe = (page: Page, dy: number) => trackpad(page, dy, 12, Date.now() / 1000 + 0.3);

test('a vertical wheel gesture Switches exactly one Book, its momentum ignored; a horizontal one Turns', async ({
  page,
}) => {
  await open(page, one);
  await trackpad(page, 30);
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await expect(heading(page)).toHaveText(titles[1]!);
  await expect(counter(page)).toContainText(stepAt(1, two));
  await trackpad(page, -30); // a new gesture, up
  await expect(page).toHaveURL(one);
  await expect(counter(page)).toContainText(stepAt(1, one));
  const b = (await page.locator('.book-view:visible').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.wheel(60, 0);
  await expect(counter(page)).toContainText(stepAt(2, one));
  await expect(page).toHaveURL(one);
});

/**
 * Every frame of a Switch, until the curl shows the new Book's first Spread with every Sheet flat: whether the cube's
 * incoming face is a closed Book, and whether a Sheet is in flight (the still image hides) once the cube has gone.
 */
const sampleArrival = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ closed: boolean; turning: boolean }>((done) => {
        const seen = { closed: false, turning: false };
        let had = false;
        const frame = () => {
          const shows = (e: Element) => e.checkVisibility();
          const cube = document.querySelector('.cube');
          const face = cube?.querySelector('[data-face=to]');
          if (face) {
            had = true;
            seen.closed ||= !!face.querySelector('.face-cover');
          }
          const still = [...document.querySelectorAll<HTMLElement>('.book-still')].find(shows);
          const turning = !cube && still?.style.visibility === 'hidden';
          if (had) seen.turning ||= turning;
          const n = [...document.querySelectorAll('.book-counter')].find(shows)?.textContent;
          if (had && !cube && !turning && n?.startsWith('2 /')) done(seen);
          else requestAnimationFrame(frame);
        };
        frame();
      }),
  );

for (const [how, acts] of [
  ['↓ and wheel', [(page: Page) => page.keyboard.press('ArrowDown'), (page: Page) => trackpad(page, 30)]],
  ['swipe and Book dot', [(page: Page) => swipe(page, 0.8, 0.3), (page: Page) => dots(page).nth(2).click()]],
] as const) {
  test(`from an open Book the next one arrives open, by ${how}: its first Spread is on the cube, no Sheet Turns after it (#390)`, async ({
    page,
  }) => {
    test.slow(); // animated Switches in CI's software WebGL
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, one);
    await page.keyboard.press('ArrowRight');
    await expect(counter(page)).toContainText(stepAt(2, one));
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const [i, act] of acts.entries()) {
      const seen = sampleArrival(page);
      await act(page);
      expect(await seen).toEqual({ closed: false, turning: false });
      await expect(heading(page)).toHaveText(titles[i + 1]!);
      await expect(counter(page)).toContainText(stepAt(2, [two, three][i]!));
    }
  });
}

test('a drag from an open Book that springs back leaves the other Book on its Cover (#390)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, one);
  await page.keyboard.press('ArrowRight');
  await expect(counter(page)).toContainText(stepAt(2, one));
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const move = await pressAt(page, 0.5, 0.8);
  await move(0.5, 0.65);
  // the other Book is open on the cube
  await expect(cube(page).locator('[data-face=to] .face-board')).toHaveAttribute('data-spread', 'true');
  await page.waitForTimeout(300); // holding still: not a flick
  await move(0.5, 0.65, 1);
  await page.mouse.up();
  await landed(page);
  await expect(page).toHaveURL(one);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('ArrowLeft'); // closed: from a closed Book the next one arrives as it was left
  await expect(counter(page)).toContainText(stepAt(1, one));
  await page.keyboard.press('ArrowDown');
  await landed(page);
  await expect(counter(page)).toContainText(stepAt(1, two));
});

/** The middle of an element, CSS px. */
const middle = async (page: Page, selector: string) => {
  const b = (await page.locator(selector).locator('visible=true').boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

// #391: cancelled, so the browser does not pull the page too
test('a vertical wheel gesture anywhere on the Book screen is cancelled and Switches one Book', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, one);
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

test('a long description scrolls inside the Book info by wheel, and nothing Switches (#391)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, one);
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
  test('a vertical swipe beside the Book, on the bars, on the cube and on the Book info’s veil never pans the page (#391)', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, one);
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
      await trackpad(page, -30, 3, Date.now() / 1000 - 0.2);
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
  test(`two Switches back to back by ${how} never blank the Book; the last Book asked for shows (#291)`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await open(page, '/en/books/placeholder-three');
    // every frame until the cube has come and gone twice: the narrowest cube face, or the visible canvas's width
    const widths = page.evaluate(
      () =>
        new Promise<number[]>((done) => {
          const widths: number[] = [];
          let cubes = 0;
          let had = false;
          const frame = () => {
            const cube = document.querySelector('.cube');
            if (cube && !had) cubes++;
            had = !!cube;
            const faces = cube
              ? [...cube.querySelectorAll('.face-board')]
              : [...document.querySelectorAll('.book-view')].filter((v) =>
                  v.checkVisibility({ visibilityProperty: true }),
                );
            widths.push(Math.min(...faces.map((f) => f.getBoundingClientRect().width)));
            if (
              cubes > 0 &&
              !cube &&
              widths.length > 1 &&
              document.querySelector('.book-view')?.checkVisibility({ visibilityProperty: true })
            )
              done(widths);
            else requestAnimationFrame(frame);
          };
          frame();
        }),
    );
    await twice(page);
    expect(Math.min(...(await widths))).toBeGreaterThan(100);
    await expect(page).toHaveURL(one);
    await expect(heading(page)).toHaveText(titles[0]!);
    await expect(cube(page)).toBeHidden({ timeout: 20_000 });
  });
}

test('a Switch also works from the End card, by drag and by wheel', async ({ page }) => {
  await open(page, one);
  for (let n = 2; n <= endStep(one); n++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('.end-card:visible')).toBeVisible();
  await swipe(page, 0.8, 0.3);
  await expect(page).toHaveURL('/en/books/placeholder-two');
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.end-card:visible')).toBeVisible(); // reopens on the End card
  await trackpad(page, 30);
  await expect(page).toHaveURL('/en/books/placeholder-two');
});

test('reduced motion: a swipe is an instant change, the cube never follows the finger', async ({ page }) => {
  await open(page, one);
  const turns = sampleTurn(page, 1500);
  await swipe(page, 0.8, 0.3);
  expect((await turns).filter((t) => t !== null && t !== 0 && t !== 1)).toEqual([]);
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
          /** An End card's art, font and colours (#424). */
          const look = (card: Element) => {
            const art = card.querySelector<HTMLImageElement>('.end-pastedown');
            return [
              art ? `${art.srcset} ${getComputedStyle(art).objectFit}` : 'no art',
              ...['h2', '.end-cover', '.end-contact'].map((s) => {
                const { fontFamily, fontSize, color, backgroundColor } = getComputedStyle(card.querySelector(s)!);
                return [s, fontFamily, fontSize, color, backgroundColor].join(' ');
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
              cube = [...face.children].map((c) => box(c.getBoundingClientRect()));
              const small = face.querySelector('.end-cover');
              end = !!small;
              if (small) {
                cube.push(box(small.getBoundingClientRect())); // the End card's small cover (#424)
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
              if (end) viewer.push(box(view.querySelector('.end-cover')!.getBoundingClientRect()));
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
  test(`at ${width}×${height} the cube's last frame lays out the Book exactly as the viewer's first: Page, Spread, End card; wheel, swipe and dots`, async ({
    page,
  }) => {
    test.slow(); // animated Switches in CI's software WebGL
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    /** The counter at step `n`, from its first digit: "12 / 13" (the End card on a phone) also contains "2 / 13". */
    const total = steps(two, width > height ? 'spread' : 'page');
    const at = (n: number) => new RegExp(`^${n} / ${total}`);
    await open(page, two);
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
    // left at the End card, so the closed Book arrives open (#390)
    await expect(counter(page)).toHaveText(at(2), { timeout: 20_000 });

    // onto the End card, by wheel
    const s = await expectSeamlessSwap(page, () => trackpad(page, -30), true);
    expect(s.seeThrough).toBe(wide); // in a Spread the last Sheet has no back Page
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
    await expectSeamlessSwap(page, () => trackpad(page, -30), false);
  });
}

for (const [width, height] of [
  [390, 844],
  [1280, 800],
] as const)
  test(`at ${width}×${height} a Book closed on its Back cover is on the cube at the open Book's size, then large as before, comes back closed, and brings the next Book on its Cover (#425, #426)`, async ({
    page,
  }) => {
    test.slow(); // animated Switches in CI's software WebGL
    await page.setViewportSize({ width, height });
    await open(page, one);
    const view = width > height ? 'spread' : 'page';
    const last = steps(one, view);
    for (let n = 2; n <= last; n++) {
      await page.keyboard.press('ArrowRight');
      await expect(counter(page)).toContainText(`${n} / ${last}`);
    }
    const closed = page.locator('.face-cover[data-back]'); // the still image under the curl, then the cube's face
    const still = (await closed.first().boundingBox())!;
    const { small, large } = await closedPlaces(page, one, 'backCover', view);
    expect(still).toEqual(large);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.keyboard.press('ArrowDown');
    await landed(page);
    await expect(counter(page)).toHaveText(/^1 \//);
    /** The closed Back cover's box on the last frame of the cube that brings it. */
    const face = page.evaluate(
      () =>
        new Promise<{ x: number; y: number; width: number; height: number }>((done) => {
          let last: DOMRect | undefined;
          const frame = () => {
            const back = document.querySelector('.cube [data-face=to] .face-cover[data-back]');
            if (back) last = back.getBoundingClientRect();
            else if (last) return done({ x: last.x, y: last.y, width: last.width, height: last.height });
            requestAnimationFrame(frame);
          };
          frame();
        }),
    );
    await page.keyboard.press('ArrowUp');
    const box = await face;
    for (const k of ['x', 'y', 'width', 'height'] as const)
      expect(Math.abs(box[k] - small[k]), k).toBeLessThanOrEqual(1);
    await landed(page);
    // it grows once the cube has settled; the still image, which shows once it stands, is where it was
    await expect(page.locator('.book-still')).toBeVisible({ timeout: 20_000 });
    expect(await closed.first().boundingBox()).toEqual(still);
    await expect(counter(page)).toHaveText(`${last} / ${last}${en.Book.backCover}`);
  });
