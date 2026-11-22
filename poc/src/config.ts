// Every tunable. Lengths are in page widths (W = 1) unless noted. Defaults are starting values
// from docs/plan.md, untuned against Books (poc/public/reference/ was empty).

export const DEFAULTS = {
  layout: 'single' as 'single' | 'spread',
  /** single mode: the curling sheet is the page image ('page') or the whole screen ('screen') */
  sheet: 'page' as 'page' | 'screen',
  // radius R = clamp(k·L, rMin, rMax) · min(1, L / rSoft)
  k: 0.15,
  rMin: 0.05,
  rMax: 0.15,
  rSoft: 0.1,
  taper: 0,
  mesh: 128, // segments across the page width (rows follow the aspect, square cells)
  grabZone: 0.2, // tap zone at the outer edges; drags start anywhere on the page
  dragThreshold: 8, // CSS px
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
export type NumKey = { [K in keyof Params]: Params[K] extends number ? K : never }[keyof Params];
export type BoolKey = { [K in keyof Params]: Params[K] extends boolean ? K : never }[keyof Params];

type Range = { key: NumKey; label: string; min: number; max: number; step: number };
export const GROUPS: { title: string; ranges: Range[]; checks?: { key: BoolKey; label: string }[] }[] = [
  {
    title: 'Radius',
    ranges: [
      { key: 'k', label: 'k (R per L)', min: 0, max: 0.5, step: 0.005 },
      { key: 'rMin', label: 'R min', min: 0, max: 0.3, step: 0.005 },
      { key: 'rMax', label: 'R max', min: 0, max: 0.4, step: 0.005 },
      { key: 'rSoft', label: 'soft start L', min: 0, max: 0.4, step: 0.005 },
      { key: 'taper', label: 'cone (taper)', min: -2, max: 2, step: 0.05 },
    ],
  },
  {
    title: 'Shading',
    ranges: [
      { key: 'backWhite', label: 'back: white share', min: 0, max: 1, step: 0.01 },
      { key: 'backShade', label: 'back: darken', min: 0, max: 0.3, step: 0.005 },
      { key: 'selfShadow', label: 'self-shadow', min: 0, max: 0.5, step: 0.005 },
      { key: 'highlight', label: 'highlight', min: 0, max: 0.4, step: 0.005 },
      { key: 'hlPos', label: 'highlight pos (×π)', min: 0.5, max: 1, step: 0.01 },
      { key: 'hlWidth', label: 'highlight width (×π)', min: 0.01, max: 0.5, step: 0.01 },
    ],
  },
  {
    title: 'Shadows',
    ranges: [
      { key: 'shadow', label: 'under-page shadow', min: 0, max: 1, step: 0.01 },
      { key: 'shadowSigma', label: 'under-page softness ×R', min: 0, max: 3, step: 0.05 },
      { key: 'flapShadow', label: 'flap shadow', min: 0, max: 1, step: 0.01 },
      { key: 'flapSigma', label: 'flap softness ×R', min: 0, max: 3, step: 0.05 },
    ],
  },
  {
    title: 'Gesture & spring',
    ranges: [
      { key: 'grabZone', label: 'tap zone (×W)', min: 0.05, max: 0.5, step: 0.01 },
      { key: 'dragThreshold', label: 'drag threshold px', min: 0, max: 20, step: 1 },
      { key: 'completeAt', label: 'complete at progress', min: 0.1, max: 0.9, step: 0.01 },
      { key: 'flickVelocity', label: 'flick velocity W/s', min: 0.05, max: 3, step: 0.05 },
      { key: 'omega', label: 'spring ω rad/s', min: 4, max: 40, step: 0.5 },
      { key: 'zeta', label: 'spring ζ', min: 0.3, max: 2, step: 0.05 },
      { key: 'predictMs', label: 'pointer prediction ms', min: 0, max: 30, step: 1 },
    ],
  },
  {
    title: 'Render',
    ranges: [
      { key: 'mesh', label: 'mesh segments', min: 8, max: 256, step: 8 },
      { key: 'fov', label: 'camera FOV °', min: 1, max: 60, step: 1 },
      { key: 'dprCap', label: 'DPR cap', min: 1, max: 3, step: 0.5 },
    ],
    checks: [{ key: 'wireframe', label: 'wireframe' }],
  },
];

const STORE = 'poc.params.v1';

export function loadParams(): Params {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return sanitize(JSON.parse(raw));
  } catch {
    /* private mode or bad JSON: defaults */
  }
  return { ...DEFAULTS };
}

export function saveParams(p: Params): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(p));
  } catch {
    /* ignore */
  }
}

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
    else if (key === 'sheet' && (v === 'page' || v === 'screen')) out.sheet = v;
  }
  return out;
}
