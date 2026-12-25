// Every tunable of the viewer. Lengths are in page widths (W = 1) unless noted. Defaults are
// final: the owner settled on them on 2026-12-02.

export const DEFAULTS = {
  layout: 'single' as 'single' | 'spread',
  // radius R = clamp(k·L, rMin, rMax) · min(1, L / rSoft)
  k: 0.15,
  rMin: 0.05,
  rMax: 0.15,
  rSoft: 0.1,
  mesh: 128, // segments across the page width (rows follow the aspect, square cells)
  grabZone: 0.2, // edge zone: a drag from here follows at once, from elsewhere it catches up (#69); clicks Turn anywhere
  dragThreshold: 8, // CSS px
  catchUp: 0.2, // s: a drag from outside the edge zone (grabZone) brings the outer edge to the finger in this time (0 = at once)
  wheelThreshold: 40, // CSS px of horizontal wheel / trackpad movement that Turns a Page
  completeAt: 0.5,
  flickVelocity: 0.4, // W/s
  omega: 16,
  zeta: 1,
  backWhite: 0.8,
  backShade: 0.04,
  highlight: 0.1,
  hlPos: 0.8,
  hlWidth: 0.12,
  selfShadow: 0.2,
  shadow: 0.5,
  shadowSigma: 1,
  boardShadow: 0.25, // the Cover's and the back Board's: a whole Board's shadow at a Page's strength was far too dark
  flapShadow: 0.2, // was 0.35, a grey patch on a white Page
  flapSigma: 0.8,
  fov: 25,
  dprCap: 3,
  jumpZoom: false, // a closed Book changes its size and place at once, not as its Board Turns (reduced motion, #426)
  lifts: true, // a corner lifts by itself (`Viewer.lift`) and under the mouse; not under reduced motion (#475)
};

export type Params = typeof DEFAULTS;
