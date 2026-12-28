// Which image lies on which side of which Sheet. The images are the Pages in order, the Cover first (0), and after them the
// Back cover, where the Book has a back Board (`Stage.back`). -1 is none.

import { isBack, isSpread, type Stage } from './stage';

export class BookOrder {
  /**
   * The Page on the back of a Spread Book's last Sheet, where no Page of its own lies: the endpaper's left half (#459).
   * Without it the back shows the last Page through the paper.
   */
  lastBack: number | undefined;
  private readonly stage: Stage;
  private readonly images: { readonly count: number };

  constructor(stage: Stage, images: { readonly count: number }) {
    this.stage = stage;
    this.images = images;
  }

  /** The number of Pages, Cover included; the Back cover is none. */
  get pages(): number {
    return Math.max(0, this.images.count - Number(!!this.stage.back));
  }

  /** The number of Sheets, the back Board included. */
  get sheets(): number {
    const n = isSpread(this.stage) ? Math.ceil(this.pages / 2) : this.pages;
    return n && this.stage.back ? n + 1 : n;
  }

  /** The last Sheet of paper: a back Board comes after it. */
  get lastPaper(): number {
    return this.sheets - 1 - Number(!!this.stage.back);
  }

  /** The image right of the spine with `turned` Sheets turned: the Back cover's from the End card on, where there is one. */
  imageAt(turned: number, pages = this.pages): number {
    const i = isSpread(this.stage) ? 2 * turned : turned;
    return this.stage.back ? Math.min(i, pages) : i;
  }

  /** The Page on the front of Sheet `j`; none on the back Board, where the End card lies. */
  front(j: number): number {
    if (isBack(this.stage, j)) return -1;
    return isSpread(this.stage) ? 2 * j : j;
  }

  /** The image on its back; none where one Page is shown. */
  back(j: number): number {
    if (isBack(this.stage, j)) return this.pages;
    if (!isSpread(this.stage)) return -1;
    return 2 * j + 1 < this.pages ? 2 * j + 1 : (this.lastBack ?? -1);
  }

  /** `lastBack`, once the Book at image `at` is a Turn or two from showing it. */
  endpaper(at: number): number[] {
    const own = this.pages % 2 === 0; // the last Sheet's back is a Page of its own
    if (this.lastBack === undefined || own || !isSpread(this.stage) || at + 3 < this.pages) return [];
    return [this.lastBack];
  }
}
