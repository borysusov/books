import { expect, test, type Page } from './test';
import { counter } from './book';
import en from '../messages/en.json' with { type: 'json' };
import { stepAt } from './stored';

// A press on the home screen before the page's script runs (#431). A tap on a Cover: opening.e2e.ts (#384).
const one = { slug: 'placeholder-one', title: 'Книга-заглушка' };
test.use({ reducedMotion: 'reduce' });

const info = (page: Page) => page.getByRole('button', { name: en.Book.info }).first();
const menuButton = (page: Page) => page.getByRole('button', { name: `${en.LanguageSwitcher.label}: ` });

/** The home screen from its HTML alone, the site's code held back as on a slow line. Returns what lets the code go. */
const beforeCode = async (page: Page) => {
  let release!: () => void;
  const code = new Promise<void>((done) => (release = done));
  await page.route(/\/_next\/static\/chunks\/.+\.js$/, async (route) => {
    await code;
    await route.continue();
  });
  await page.goto('/en', { waitUntil: 'domcontentloaded' });
  return release;
};

test('one press on ⓘ before the page’s script runs opens the Book info (#431) @unit', async ({ page }) => {
  const release = await beforeCode(page);
  await info(page).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  release();
  await expect(page.getByRole('dialog').getByRole('heading', { name: one.title })).toBeVisible();
});

test('one press on the language menu before the page’s script runs opens it (#431) @unit', async ({ page }) => {
  const release = await beforeCode(page);
  await menuButton(page).click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  release();
  await expect(page.getByRole('menu')).toBeVisible();
});

test('a press on ⓘ and then on a Cover, before the page’s script runs, opens only the Book (#431) @unit', async ({
  page,
}) => {
  const release = await beforeCode(page);
  // any Book info that shows, however briefly
  await page.evaluate(() => {
    const w = window as unknown as { infoSeen?: boolean };
    w.infoSeen = false;
    new MutationObserver(() => (w.infoSeen ||= !!document.querySelector('[role=dialog]'))).observe(document.body, {
      childList: true,
      subtree: true,
    });
  });
  await info(page).click();
  await page.getByRole('link', { name: one.title }).click({ noWaitAfter: true });
  release();
  await expect(page).toHaveURL(`/en/books/${one.slug}`);
  await expect(counter(page)).toContainText(stepAt(2, one.slug));
  // the same document: the Book opened with no reload, and no Book info on the way
  expect(await page.evaluate(() => (window as unknown as { infoSeen?: boolean }).infoSeen)).toBe(false);
});
