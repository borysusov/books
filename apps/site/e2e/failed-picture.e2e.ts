import { expect, test, type Page } from './test';
import { pixels } from './pixels';
import { stepAt, steps, stored } from './stored';

// A picture that fails to load (#450): its blur stands in, and it is asked for again until it comes.
const one = '/en/books/placeholder-one';
const book = () => stored(one); // read in a test: the store may not be there yet when the tests are listed

/** Fails every request of `hash`'s picture until `let through`; the elements' and the viewer's alike. */
const failing = async (page: Page, hash: string) => {
  let down = true;
  await page.route(
    (url) => url.pathname.includes(hash),
    (route) => (down ? route.abort() : route.continue()),
  );
  return () => (down = false);
};

/** What the curl alone draws in the middle of the Book: no still image under it. */
const drawn = async (page: Page) => {
  const still = await page.addStyleTag({ content: '.book-still { visibility: hidden !important }' });
  const { x, y, width, height } = (await page.locator('.book-view').boundingBox())!;
  const px = (await pixels(page, { x: x + width / 2 - 100, y: y + height / 2 - 100, width: 200, height: 200 })).flat();
  await still.evaluate((style) => (style as Element).remove());
  return px;
};
/** The mean colour, as screen values (0–1): a blur is made by averaging those, not light. */
const mean = (px: number[][]) => [0, 1, 2].map((ch) => px.reduce((sum, p) => sum + p[ch]! ** (1 / 2.2), 0) / px.length);
/** The most any px differs, linear light. */
const differs = (a: number[][], b: number[][]) =>
  a.reduce((max, p, i) => Math.max(max, ...p.map((v, ch) => Math.abs(v - b[i]![ch]!))), 0);
/** The picture comes in by itself, sharp: the edges in it are no longer the blur's. */
const comesIn = (page: Page, blurred: number[][]) =>
  expect.poll(async () => differs(await drawn(page), blurred), { timeout: 40_000 }).toBeGreaterThan(0.05);

for (const [name, viewport] of [
  ['phone', { width: 390, height: 844 }],
  ['desktop', { width: 1280, height: 800 }],
] as const) {
  test(`a Cover whose picture fails is never black or empty: its blur stands in until it comes, ${name} (#450)`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize(viewport);
    const comes = await failing(page, book().cover.hash);
    await page.goto(one);
    await expect(page.locator('.book-counter')).toContainText('1 /', { timeout: 15_000 });
    const blurred = await drawn(page);
    comes();
    await comesIn(page, blurred);
    // the blur was the same picture: its mean colour is the sharp one's
    const [soft, sharp] = [mean(blurred), mean(await drawn(page))];
    for (const ch of [0, 1, 2]) expect(Math.abs(soft[ch]! - sharp[ch]!), `${soft} ~ ${sharp}`).toBeLessThan(0.1);
  });
}

test('on a phone, a Page whose picture fails never shows the End card in its place, and comes in by itself (#450)', async ({
  page,
}) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  const comes = await failing(page, book().pages[0]!.hash);
  await page.goto(one);
  await expect(page.locator('.book-counter')).toContainText('1 /', { timeout: 15_000 });
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.book-counter')).toContainText(stepAt(2, one, 'page'));
  await page.waitForTimeout(1500); // the Turn has landed

  // what the curl draws covers all that lies under it: hiding the End card changes nothing
  const blurred = await drawn(page);
  const hide = await page.addStyleTag({ content: '.end-card { visibility: hidden !important }' });
  expect(differs(await drawn(page), blurred)).toBeLessThan(0.02);
  await hide.evaluate((style) => (style as Element).remove());

  comes();
  await comesIn(page, blurred);
});

test('a Back cover whose picture fails is its blur until it comes, and the Book closes on it at once (#450)', async ({
  page,
}) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 800 });
  const comes = await failing(page, book().backCover!.hash);
  await page.goto(one);
  await expect(page.locator('.book-counter')).toContainText('1 /', { timeout: 15_000 });
  for (let n = 2; n <= steps(one); n++) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.book-counter')).toContainText(stepAt(n, one), { timeout: 15_000 });
    await page.waitForTimeout(1500); // the Turn has landed
  }
  const blurred = await drawn(page);
  comes();
  await comesIn(page, blurred);
  const [soft, sharp] = [mean(blurred), mean(await drawn(page))];
  for (const ch of [0, 1, 2]) expect(Math.abs(soft[ch]! - sharp[ch]!), `${soft} ~ ${sharp}`).toBeLessThan(0.1);
});
