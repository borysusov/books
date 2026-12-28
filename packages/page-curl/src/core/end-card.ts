// The host's End card: an element under the canvas, laid on the back Board's inside and turned with it, so it looks drawn too.

import type { Rect } from './frame';

/** An opacity no eye sees, and yet drawn: Chrome skips a layer under half a step of 255. */
const UNSEEN = '0.002';

export class EndCard {
  private readonly style: CSSStyleDeclaration;
  private pose = '';

  constructor(element: HTMLElement) {
    this.style = element.style;
    Object.assign(this.style, { position: 'absolute', zIndex: '0', transformOrigin: '0 0' });
    this.show(false);
  }

  /** Not shown before the Book is drawn over it. */
  show(shown: boolean): void {
    this.style.visibility = shown ? '' : 'hidden';
  }

  /** Lays it over `page`, the right Page of the open Book. */
  place({ x, y, w, h }: Rect): void {
    Object.assign(this.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  }

  /**
   * `transform`: puts it, about its left top corner, where the canvas draws the Board's inside, '' lying flat;
   * `covered`: nothing of it may be seen.
   */
  lie(transform: string, covered: boolean): void {
    const pose = `${transform} ${covered}`;
    if (pose === this.pose) return;
    this.pose = pose;
    Object.assign(this.style, {
      transform,
      // a layer of its own while it moves: drawn once, not anew at every size. Covered, it stays drawn: Safari decodes
      // its pictures only when it draws them, which would be in the Turn that shows it
      willChange: transform || covered ? 'transform' : '',
      opacity: covered ? UNSEEN : '',
      pointerEvents: covered ? 'none' : '',
    });
  }
}
