// What the mouse, the fingers and the wheel do on the Book: the browser's events for the `TurnController`, and the mouse's
// hand.

import type { TurnController } from './gesture';
import { scrollsText, swipeAxis } from './wheel';
import { zoomed } from './zoom';

/** What on the End card takes its own presses. */
const CONTROLS = 'a, button, [contenteditable]';

export class BookInput {
  private readonly box: HTMLElement;
  private readonly ctrl: TurnController;
  private readonly viewer: { wake(): void; committed(): void };
  private readonly off: (() => void)[] = [];
  /** The press is a mouse's, whose `buttons` tell whether it is still held. */
  private mouse = false;
  /** Where the mouse last was over the container, and whether on a control of the End card. */
  private mouseAt: { cx: number; cy: number; control: boolean } | undefined;

  /** Listens on `box`, the viewer's container. `committed`: a Turn may have been; `wake`: something may move. */
  constructor(box: HTMLElement, ctrl: TurnController, viewer: { wake(): void; committed(): void }) {
    this.box = box;
    this.ctrl = ctrl;
    this.viewer = viewer;
    this.listen();
  }

  dispose(): void {
    for (const f of this.off) f();
  }

  /** The mouse's hand over the Book: open, closed while it holds it, and the usual pointer beside the Book and on a control. */
  private hand(e: PointerEvent): void {
    if (e.pointerType !== 'mouse') return;
    this.mouseAt = { cx: e.clientX, cy: e.clientY, control: !!(e.target as Element).closest?.(CONTROLS) };
    this.showHand();
  }

  /** Shows it again where the mouse lies still and the Book changed under it. */
  showHand(): void {
    if (!this.mouseAt) return;
    const { cx, cy, control } = this.mouseAt;
    const open = !control && this.ctrl.over(cx, cy) ? 'grab' : '';
    const { pointer } = this.ctrl;
    const holds = pointer && (!pointer.outside || pointer.state === 'dragging'); // a click beside the Book holds nothing
    this.box.style.cursor = holds ? 'grabbing' : open;
  }

  /** The mouse is at `at`, held up, and may lift a corner there; null: it is not. */
  hover(at: { cx: number; cy: number } | null): void {
    this.ctrl.hover(zoomed() ? null : at);
    if (this.ctrl.lifted && this.ctrl.animating) this.viewer.wake();
  }

  /** What a lift shows has come in: the mouse may be waiting at a corner, with no further move. */
  hoverAgain(): void {
    this.ctrl.liftHovered();
    if (this.ctrl.lifted) this.viewer.wake();
  }

  private listen(): void {
    const c = this.box;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      c.addEventListener(type, fn);
      this.off.push(() => c.removeEventListener(type, fn));
    };
    on('pointerdown', (e) => {
      if (e.button !== 0) return;
      // zoomed in, a finger moves the view; a second finger is a pinch (`second`)
      if (e.pointerType === 'touch' && (zoomed() || !e.isPrimary)) return;
      // a press on a link, a button or editable text in the end slot is theirs: capturing it would retarget
      // the click to the container, and a tap would Turn back instead of placing the caret
      if ((e.target as Element).closest(CONTROLS)) return;
      if (scrollsText(e.target)) return; // the finger scrolls it
      try {
        c.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic or already released pointer */
      }
      this.mouse = e.pointerType === 'mouse';
      this.ctrl.down(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      this.hand(e);
      this.viewer.wake();
    });
    // under a mouse the Book is there to be taken: an open hand, and near a Page's outer edge its corner lifts (#478)
    on('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.hand(e);
      const free = !e.buttons && !(e.target as Element).closest(CONTROLS);
      this.hover(free ? { cx: e.clientX, cy: e.clientY } : null);
    });
    on('pointerleave', () => {
      this.mouseAt = undefined;
      this.hover(null);
    });
    // a second finger, wherever it lands, starts a pinch: the Page falls back, and the first finger's moves are no Turn
    const second = (e: PointerEvent) => {
      const held = this.ctrl.pointer;
      if (!held || e.pointerType !== 'touch' || e.isPrimary || e.pointerId === held.id) return;
      this.ctrl.cancel(held.id);
      this.viewer.wake();
    };
    window.addEventListener('pointerdown', second);
    this.off.push(() => window.removeEventListener('pointerdown', second));
    // on the window, before anything else hears them: the canvas is hidden while the Switch's cube stands in for it
    const onWindow = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(type, fn, true);
      this.off.push(() => window.removeEventListener(type, fn, true));
    };
    // The release of a mouse may never come (a system menu, another window): then the cube would wait for it for good.
    // Any sign that the button is up, or that the Visitor went on to something else, ends the drag.
    const letGo = () => {
      this.ctrl.letGo();
      this.viewer.committed();
      this.viewer.wake();
    };
    const lost = (e: MouseEvent) => this.ctrl.pointer !== null && this.mouse && !(e.buttons & 1);
    onWindow('pointerdown', (e) => {
      if (this.mouse && this.ctrl.pointer && e.button === 0) letGo();
    });
    onWindow('wheel', (e) => {
      if (lost(e)) letGo();
    });
    onWindow('keydown', () => {
      if (this.ctrl.pointer?.state === 'vertical') letGo();
    });
    onWindow('contextmenu', () => {
      if (this.mouse && this.ctrl.pointer) letGo();
    });
    onWindow('pointermove', (e) => {
      if (this.ctrl.pointer?.id !== e.pointerId) return;
      if (lost(e)) return letGo();
      this.ctrl.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      this.viewer.wake();
    });
    onWindow('pointerup', (e) => {
      if (this.ctrl.pointer?.id !== e.pointerId) return;
      this.ctrl.up(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      this.hand(e);
      this.viewer.committed();
      this.viewer.wake();
    });
    on('wheel', (e) => {
      if (zoomed()) return; // it moves the view
      const { axis, d } = swipeAxis(e);
      if (axis ? axis === 'y' : Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault(); // no browser back/forward swipe
      if (!axis || !d) return;
      this.ctrl.wheel(d, e.timeStamp);
      this.viewer.wake();
    });
    onWindow('pointercancel', (e) => {
      if (this.ctrl.pointer?.id !== e.pointerId) return;
      this.ctrl.cancel(e.pointerId);
      this.viewer.wake();
    });
  }
}
