// Where the finger was in the last moments, and so how fast it moves.

/** The pointer at a time: ms, client px. */
export type Sample = { t: number; cx: number; cy: number };

/**
 * Keeps the samples from `start` on, the first of them where the pointer was right then, between two moves. On slow
 * frames the moves come so far apart that the later ones alone may all lie at the release point: a swipe with no speed.
 */
export function trim(samples: Sample[], start: number): void {
  while (samples.length > 1 && samples[1]!.t <= start) samples.shift();
  const [a, b] = samples;
  if (!a || !b || a.t >= start) return;
  const k = (start - a.t) / (b.t - a.t);
  samples[0] = { t: start, cx: a.cx + k * (b.cx - a.cx), cy: a.cy + k * (b.cy - a.cy) };
}

/** The first and the last sample, and the seconds between them; null when that is too short to tell a speed. */
export function lastWay(samples: Sample[]): { a: Sample; b: Sample; dt: number } | null {
  const [a, b] = [samples[0]!, samples[samples.length - 1]!];
  const dt = (b.t - a.t) / 1000;
  return dt > 0.004 ? { a, b, dt } : null; // null also for NaN: `letGo`, which has no time
}
