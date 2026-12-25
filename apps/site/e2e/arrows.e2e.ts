import { expect, test, type Page } from './test';
import en from '../messages/en.json' with { type: 'json' };
import { counter, visit } from './book';
import { openCover } from './closed-book';
import { signInAsOwner } from './owner';
import { stepAt } from './stored';

// The three round arrow buttons of a Book screen (#447): back to the Shelf, ‹ and ›. Reads only, so it may run beside
// edit.e2e.ts, which writes the Draft.
const one = '/en/books/placeholder-one';
// Turns are instant: CI renders WebGL in software
test.use({ reducedMotion: 'reduce' });

const desktop = { width: 1280, height: 800 };
const small = { width: 390, height: 844 };

const back = (page: Page) => page.getByRole('link', { name: en.Book.back, exact: true });
const prev = (page: Page) => page.getByRole('button', { name: en.Book.prev, exact: true });
const next = (page: Page) => page.getByRole('button', { name: en.Book.next, exact: true });

const open = async (page: Page, path: string, viewport = desktop) => {
  await page.setViewportSize(viewport);
  await visit(page, path);
};

for (const { screen, path, viewport, arrows } of [
  { screen: 'public, desktop', path: one, viewport: desktop, arrows: [back, prev, next] },
  { screen: 'public, small window', path: one, viewport: small, arrows: [back, prev, next] },
  { screen: 'edit, desktop', path: '/en/edit/books/placeholder-one', viewport: desktop, arrows: [back, prev, next] },
  { screen: 'edit, small window', path: '/en/edit/books/placeholder-one', viewport: small, arrows: [back, prev, next] },
]) {
  test(`each drawn arrow is centred in its button within 0.5 px: ${screen}`, async ({ page }) => {
    const edit = path.includes('/edit/');
    test.skip(edit && !!process.env.E2E_RELEASE, 'the release build has no Edit mode');
    if (edit) await signInAsOwner(page);
    await open(page, path, viewport);
    for (const arrow of arrows) {
      const button = (await arrow(page).boundingBox())!;
      const drawn = (await arrow(page).locator('svg path').boundingBox())!;
      expect(Math.abs(drawn.x + drawn.width / 2 - (button.x + button.width / 2))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(drawn.y + drawn.height / 2 - (button.y + button.height / 2))).toBeLessThanOrEqual(0.5);
    }
  });
}

test.describe('by hand', () => {
  test.use({ hasTouch: true });
  for (const [how, press] of [
    ['mouse', (page: Page, arrow: typeof back) => arrow(page).click()],
    ['tap', (page: Page, arrow: typeof back) => arrow(page).tap()],
    ['keyboard', (page: Page, arrow: typeof back) => arrow(page).press('Enter')],
  ] as const) {
    test(`‹, › and the back arrow keep their names and work by ${how}`, async ({ page }) => {
      await open(page, one);
      await openCover(page); // the closed Book covers ‹ and › on a desktop (#426; closed-book.e2e.ts)
      await expect(counter(page)).toContainText(stepAt(2, one));
      await expect(next(page)).toBeEnabled();
      await press(page, next);
      await expect(counter(page)).toContainText(stepAt(3, one));
      await expect(prev(page)).toBeEnabled();
      await press(page, prev);
      await expect(counter(page)).toContainText(stepAt(2, one));
      await press(page, back);
      await expect(page).toHaveURL('/en');
    });
  }
});
