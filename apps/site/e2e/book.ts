import { hydrated } from './hydrated';
import { expect, type Page } from './test';

/** `n / m` under the Book. `:visible`: Next keeps the Screen before this one mounted, but hidden (React Activity), after a client navigation. */
export const counter = (page: Page) => page.locator('.book-counter:visible');

/**
 * A Book loaded by its address can be used: hydrated, as a key or click before that does nothing, and its Pages in, which
 * is when the viewer writes the counter. The first Book of a run takes CI's software WebGL more than 5 s (#190, #193), so 15.
 */
export const ready = async (page: Page) => {
  await hydrated(page);
  await expect(counter(page)).toContainText('1 /', { timeout: 15_000 });
};

/** Goes to a Book by its address and waits until it is `ready`. From the Shelf, tap its Cover instead: that is the Opening. */
export const visit = async (page: Page, path: string) => {
  await page.goto(path);
  await ready(page);
};
