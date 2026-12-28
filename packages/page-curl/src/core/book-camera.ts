// The camera that looks at the Book, and what follows from where it stands: which point of the Book a finger is on, how the
// End card's element has to lie to look as if it were drawn too, and where a closed Book takes presses.

import { PerspectiveCamera } from 'three';
import { DEFAULTS } from './config';
import { zoomAt, type Closed, type Places, type Zoom } from './frame';
import type { Vec2 } from './math';

const TAN = Math.tan((DEFAULTS.fov * Math.PI) / 360); // of half its angle of view

export class BookCamera {
  readonly lens = new PerspectiveCamera(DEFAULTS.fov, 1, 0.1, 100);
  /** How the open Book is moved and scaled for how far it is closed now (#426). */
  zoom: Zoom = { sx: 1, sy: 1, x: 0, y: 0 };
  /** The canvas's place, px left of and above the container's corner, and its size. */
  window = { left: 0, top: 0, w: 1, h: 1 };
  /** Where the Book lies open and closed. */
  private places: Places | undefined;
  private spread = false;
  /** The part of the container the open Book is framed in, with the Page (or Spread) in its middle. */
  private box = { w: 1, h: 1 };
  private aimed = '';
  private readonly container: HTMLElement;
  /** A closed Book reaches past the container: this takes the presses on it there. */
  private readonly press: HTMLElement | undefined;
  private pressed = '';

  /** `room`: a closed Book is larger than the open one (`ViewerOptions.room`). */
  constructor(container: HTMLElement, room: boolean) {
    this.container = container;
    if (!room) return;
    this.press = document.createElement('div');
    Object.assign(this.press.style, { position: 'absolute', zIndex: '0', display: 'none' });
    container.append(this.press);
  }

  dispose(): void {
    this.press?.remove();
  }

  /** The Book has a new place; `aim` next. Whole-px offsets keep the Page on the pixel grid. */
  place(places: Places, spread: boolean, window: BookCamera['window']): void {
    const { w, h, x, y, pageW } = places.fit;
    this.places = places;
    this.spread = spread;
    this.window = window;
    this.box = { w: w + 2 * x, h: h + 2 * y };
    const dist = this.box.h / pageW / 2 / TAN;
    this.lens.position.set(spread ? 0 : 0.5, h / pageW / 2, dist);
    this.lens.near = dist * 0.05;
    this.lens.far = dist * 3;
    this.aimed = '';
  }

  private zoomFor(closed: Closed): Zoom {
    return this.places ? zoomAt(this.places, closed) : this.zoom;
  }

  /**
   * Points the camera at the Book as far as it is closed now. Its view is moved and scaled, and the canvas keeps its
   * size: a new drawing buffer in the middle of a motion would cost frames (#254).
   */
  aim(closed: Closed): void {
    const { sx, sy, x, y } = (this.zoom = this.zoomFor(closed));
    const { left, top, w, h } = this.window;
    const at = [this.box.w, this.box.h, (-left - x) / sx, (-top - y) / sy, w / sx, h / sy] as const;
    const key = at.join();
    if (key !== this.aimed) {
      this.aimed = key;
      this.lens.setViewOffset(...at); // sets the aspect and the projection
    }
    this.takePresses(closed);
  }

  /** Lays `press` over a closed Book, no further than the screen. */
  private takePresses(closed: Closed): void {
    if (!this.press || !this.places) return;
    const shut = closed.front ? this.places.front : closed.back ? this.places.back : null;
    const display = shut ? 'block' : 'none';
    if (this.press.style.display !== display) this.press.style.display = display;
    if (!shut) return;
    const { large } = shut;
    const { left, top, w, h } = this.window;
    const [x0, y0] = [Math.max(large.x, -left), Math.max(large.y, -top)];
    const [x1, y1] = [Math.min(large.x + large.w, w - 1 - left), Math.min(large.y + large.h, h - 1 - top)];
    const place = `${y0}px ${x1}px ${y1}px ${x0}px`;
    if (place === this.pressed) return;
    this.pressed = place;
    Object.assign(this.press.style, {
      left: `${x0}px`,
      top: `${y0}px`,
      width: `${x1 - x0}px`,
      height: `${y1 - y0}px`,
    });
  }

  /** The Book's point under (cx, cy) on the screen, at height `h` above it (`Stage.project`). */
  project(cx: number, cy: number, h: number, closed?: Closed): Vec2 {
    const r = this.container.getBoundingClientRect();
    const z = closed ? this.zoomFor(closed) : this.zoom;
    const nx = ((cx - r.left - z.x) / z.sx / this.box.w) * 2 - 1;
    const ny = 1 - ((cy - r.top - z.y) / z.sy / this.box.h) * 2;
    const { position, aspect } = this.lens;
    const dist = position.z - h;
    return { x: position.x + nx * TAN * aspect * dist, y: position.y + ny * TAN * dist };
  }

  /** The CSS transform, about its left top corner, of an element on the right Page turned by `angle` about the spine. */
  turned(angle: number): string {
    if (!this.places) return '';
    const { fit } = this.places;
    const [left, top] = [this.spread ? fit.x + fit.pageW : fit.x, fit.y];
    // the camera looks at the box's middle: the spine of a Spread, the middle of one Page
    const x = this.spread ? 0 : fit.w / 2;
    const y = fit.h / 2;
    const far = this.box.h / 2 / TAN;
    const { sx, sy, x: mx, y: my } = this.zoom;
    const zoom = `translate(${mx + (sx - 1) * left}px, ${my + (sy - 1) * top}px) scale(${sx}, ${sy})`;
    return `${zoom} translate(${x}px, ${y}px) perspective(${far}px) translate(${-x}px, ${-y}px) rotateY(${-angle}rad)`;
  }
}
