import { bookPlaces } from '@books/page-curl/frame';
import { boxOf } from '../../../../opening/face';

/**
 * The pull hint's words by the open Book's lower right corner: under the Book, where they are clear of the window's edge
 * and every control, else low on the Page, beside the corner that lifts (docs/plan.md "Pull hint").
 */
export function placeHint(words: HTMLElement, aspect: number, spread: boolean) {
  const box = words.parentElement!;
  const from = box.getBoundingClientRect();
  const { x, y, w, h, board, pageW } = bookPlaces({ aspect }, boxOf(box), spread).fit;
  words.style.maxWidth = '';
  const [width, height] = [words.offsetWidth, words.offsetHeight];
  const under = { left: Math.max(4 - from.left, x + w + board - width), top: y + h + board + 8 };
  const [left, top] = [from.left + under.left, from.top + under.top];
  const taken = [...(box.closest('.book-screen')?.querySelectorAll('a, button, .book-counter') ?? [])].some((el) => {
    const r = el.getBoundingClientRect();
    return r.left < left + width + 4 && r.right > left - 4 && r.top < top + height && r.bottom > top;
  });
  const room = top + height + 4 <= innerHeight && !taken;
  const onPage = () => {
    // long words take two lines there
    words.style.maxWidth = `${0.72 * pageW - 16}px`;
    return { left: x + w - 0.28 * pageW - words.offsetWidth, top: y + h - words.offsetHeight - 16 };
  };
  const at = room ? under : onPage();
  Object.assign(words.style, { left: `${Math.round(at.left)}px`, top: `${Math.round(at.top)}px` });
}
