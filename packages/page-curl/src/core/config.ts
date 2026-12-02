// Every tunable of the viewer. Lengths are in page widths (W = 1) unless noted. Defaults are
// final: the owner settled on them on 2026-12-02.

export const DEFAULTS = {
  layout: 'single' as 'single' | 'spread',
  /** single layout: what curls, the Page image ('page') or the whole viewer area ('screen') */
  curlArea: 'page' as 'page' | 'screen',
  // radius R = clamp(k·L, rMin, rMax) · min(1, L / rSoft)
  k: 0.15,
  rMin: 0.05,
  rMax: 0.15,
  rSoft: 0.1,
  taper: 0,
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
  flapShadow: 0.35,
  flapSigma: 0.8,
  fov: 25,
  dprCap: 3,
  predictMs: 0,
  timeScale: 1,
  wireframe: false,
  freeze: false,
};

export type Params = typeof DEFAULTS;

/** Keep only known keys with the right types; unknown or missing keys fall back to defaults. */
export function sanitize(input: unknown): Params {
  const out: Params = { ...DEFAULTS };
  if (!input || typeof input !== 'object') return out;
  const src = input as Record<string, unknown>;
  for (const key of Object.keys(DEFAULTS) as (keyof Params)[]) {
    const v = src[key];
    const def = DEFAULTS[key];
    if (typeof def === 'number' && typeof v === 'number' && Number.isFinite(v)) (out[key] as number) = v;
    else if (typeof def === 'boolean' && typeof v === 'boolean') (out[key] as boolean) = v;
    else if (key === 'layout' && (v === 'single' || v === 'spread')) out.layout = v;
    else if (key === 'curlArea' && (v === 'page' || v === 'screen')) out.curlArea = v;
  }
  return out;
}
