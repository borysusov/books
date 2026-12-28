// The numbers of the Page Turn, final: the owner settled on them on 2026-12-02. Lengths are in page widths (W = 1) unless
// noted.

export const DEFAULTS = {
  // radius R = clamp(k·L, rMin, rMax) · min(1, L / rSoft)
  k: 0.15,
  rMin: 0.05,
  rMax: 0.15,
  rSoft: 0.1,
  mesh: 128, // segments across the page width (rows follow the aspect, square cells)
  grabZone: 0.2, // edge zone: a drag from here follows at once, from elsewhere it catches up (#69); clicks Turn anywhere
  dragThreshold: 8, // CSS px
  catchUp: 0.2, // s: a drag from outside the edge zone (grabZone) brings the outer edge to the finger in this time
  wheelThreshold: 40, // CSS px of horizontal wheel / trackpad movement that Turns a Page
  completeAt: 0.5,
  flickVelocity: 0.4, // W/s
  omega: 16, // a Turn's spring: its speed
  paper: [1, 1, 1] as [number, number, number], // the see-through back's colour, in linear light
  backWhite: 0.8, // how much of it covers the picture that shows through
  backShade: 0.04, // and how much darker it is
  highlight: 0.1, // the light on the bend: its strength, and its middle and width as shares of the half turn (π)
  hlPos: 0.8,
  hlWidth: 0.12,
  selfShadow: 0.2, // the shade across the bend
  shadow: 0.5, // the curl's on the Page below
  boardShadow: 0.25, // the Cover's and the back Board's: a whole Board's shadow at a Page's strength was far too dark
  flapShadow: 0.2, // the turned-over flap's; much more is a grey patch on a white Page
  flapSigma: 0.8, // its softness, × R
  fov: 25,
  dprCap: 3,
};

/** The spring's speed under reduced motion: it settles within a frame, so a Turn is an instant change. */
export const INSTANT = 1000;

/**
 * One Page shown (a phone, a narrow window): how a paper Page follows the finger, lands and looks. The owner picked
 * them on a phone on 2026-12-27 (#506, #509), the first ones after values measured on Apple's own page curl
 * (`UIPageViewController`, iOS 27.0).
 */
export const ONE_PAGE = {
  k: 0.5, // the radius, as above: a larger, softer roll
  rMax: 0.3,
  omega: 21, // a Turn's spring
  maxTilt: 42.6, // degrees
  shortPull: 0.3, // up or down, the finger tilts the fold as if it had pulled at least about this far
  tiltEase: 0.04, // s: the tilt follows the finger with this delay
  tipAcross: 0.4, // a pull from this near a corner, across and along the edge, takes the Page's tip
  tipAlong: 0.42,
  tipOutside: 0.15, // the tip's fold is measured from this far outside the corner
  tipMaxTilt: 62, // degrees
  paper: [0.955, 0.905, 0.82] as [number, number, number], // the back is warm paper (#509), which hides more of the picture
  backWhite: 0.93,
  selfShadow: 0.32, // the shade across the bend
  highlight: 0.13, // the light on the bend
};
