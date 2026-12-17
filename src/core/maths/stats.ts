export function mean(xs: readonly number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

/** Population standard deviation. */
export function stdDev(xs: readonly number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / xs.length);
}

export function weightedMean(pairs: readonly (readonly [value: number, weight: number])[]): number | undefined {
  let s = 0;
  let w = 0;
  for (const [v, wt] of pairs) {
    s += v * wt;
    w += wt;
  }
  return w > 0 ? s / w : undefined;
}

/** Harmonic mean with values floored at `floor` so one zero doesn't collapse the result to 0. */
export function harmonicMean(xs: readonly number[], floor = 1): number | undefined {
  if (!xs.length) return undefined;
  return xs.length / xs.reduce((a, x) => a + 1 / Math.max(floor, x), 0);
}

export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
