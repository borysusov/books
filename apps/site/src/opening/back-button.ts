// A finger on the back button of a phone's Book: the Book screen's own (PhoneBook.tsx), and the layer's while the Book
// opens (book-opens.ts).

/** Two fingers are on the glass, one of them on the button: a zoom, not a press. */
let pinched = false;
/** For the button's `touchstart` and `touchmove`. */
export function watchPinch(e: { type: string; touches: ArrayLike<unknown> }) {
  pinched = e.touches.length > 1 || (e.type === 'touchmove' && pinched);
}

/**
 * For the button's `touchend`: it clicks here, with the finger on it or a little beside it. Safari sends no click after a
 * long press or a slide, nor where the button under the finger was another one's when it came down.
 */
export function clickOnLift(e: {
  currentTarget: EventTarget | null;
  changedTouches: ArrayLike<{ clientX: number; clientY: number }>;
  preventDefault: () => void;
}) {
  e.preventDefault(); // or the browser's own click comes too, by then maybe on a Cover
  if (pinched) return;
  const button = e.currentTarget as HTMLElement;
  const { clientX, clientY } = e.changedTouches[0]!;
  const { x, y, width } = button.getBoundingClientRect();
  const near = (d: number) => Math.abs(d - width / 2) < 1.2 * width;
  if (!button.isConnected || (near(clientX - x) && near(clientY - y))) button.click();
}
