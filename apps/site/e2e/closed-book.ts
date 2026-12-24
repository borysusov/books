import type { Page } from '@playwright/test';
import { BOARD, coverWidth } from '@books/page-curl/frame';
import type { Outline } from './pixels';
import { stored } from './stored';

/** A box as the browser paints it: at whole px, where the canvas draws the Book too. A layout may put it at 31.56. */
const painted = ({ x, y, width, height }: Outline): Outline => ({ x: Math.round(x), y: Math.round(y), width, height });

/** The Page (the right-hand one in a Spread) of the open Book, also while it is closed: the End card under it has the same rect. */
export const pageBox = async (page: Page) => painted((await page.locator('.end-card').boundingBox())!);

/** Where the closed Book stands, on its Cover or its Back cover: its still image, under the canvas. */
export const closedBook = async (page: Page): Promise<Outline> =>
  painted(
    (await page
      .locator('.book-closed picture, .book-still .face-cover')
      .filter({ visible: true })
      .first()
      .boundingBox())!,
  );

/** The part of `box` on the screen: a large closed Book may reach past its sides (#426). */
export const visible = (page: Page, box: Outline): Outline => {
  const x = Math.max(0, box.x);
  return { ...box, x, width: Math.min(page.viewportSize()!.width, box.x + box.width) - x };
};

const press = async (page: Page, across: number) => {
  const { x, y, width, height } = visible(page, await closedBook(page));
  await page.mouse.click(x + width * across, y + height / 2);
};
/**
 * Opens the closed Book as a Visitor does, by a click on its Cover: a large closed Book covers ‹ › on a desktop, and they
 * fade (#426).
 */
export const openCover = (page: Page) => press(page, 0.75);
/** Opens the Book closed on its Back cover, by a click on it, away from its spine. */
export const openBackCover = (page: Page) => press(page, 0.25);

/**
 * Where a Book of the stored shape lies closed, on its Cover or its Back cover, worked out from the ticket's rules (#426)
 * and the open Page: `small`, at the open Book's size (the Switch's cube), left of the spine for the Back cover, or on a
 * phone where the Cover lies, mirrored (#425); `large`, as it stands: the screen's height less 4% (16 px at least) above
 * and below, in the middle.
 */
export const closedPlaces = async (page: Page, path: string, side: 'cover' | 'backCover', view: 'spread' | 'page') => {
  const p = await pageBox(page);
  const screen = page.viewportSize()!;
  const board = Math.floor(BOARD * p.width);
  const { w, h } = stored(path)[side]!;
  const width = coverWidth(p.height, board, w / h, p.width);
  const spine = side === 'cover' || view === 'spread' ? p.x : screen.width - p.x;
  const small = {
    x: side === 'cover' ? spine : spine - width,
    y: p.y - board,
    width,
    height: p.height + 2 * board,
  };
  const height = Math.floor(screen.height - 2 * Math.max(16, 0.04 * screen.height));
  // one a little narrower than the Board is widened to it (#295), and keeps that shape
  const wide = Math.round(height * (width > p.width + board ? w / h : small.width / small.height));
  const large = {
    x: Math.round((screen.width - wide) / 2),
    y: Math.round((screen.height - height) / 2),
    width: wide,
    height,
  };
  return { small, large };
};
