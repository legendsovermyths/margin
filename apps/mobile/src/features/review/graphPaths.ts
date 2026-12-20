/** SVG path builders for the eval graph: d3's monotone-x curve, without d3. */

export type Pt = readonly [number, number];

function sign(x: number): number {
  return x < 0 ? -1 : 1;
}

/** Tangents per point, as d3-shape's curveMonotoneX computes them (Fritsch–Carlson). */
function tangents(p: readonly Pt[]): number[] {
  const n = p.length;
  const t = new Array<number>(n).fill(0);
  if (n < 3) return t;
  for (let i = 1; i < n - 1; i++) {
    const [x0, y0] = p[i - 1]!;
    const [x1, y1] = p[i]!;
    const [x2, y2] = p[i + 1]!;
    const h0 = x1 - x0;
    const h1 = x2 - x1;
    const s0 = h0 ? (y1 - y0) / h0 : 0;
    const s1 = h1 ? (y2 - y1) / h1 : 0;
    const q = h0 + h1 ? (s0 * h1 + s1 * h0) / (h0 + h1) : 0;
    t[i] = (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(q)) || 0;
  }
  const end = (a: Pt, b: Pt, tb: number) => {
    const h = b[0] - a[0];
    return h ? ((3 * (b[1] - a[1])) / h - tb) / 2 : tb;
  };
  t[0] = end(p[0]!, p[1]!, t[1]!);
  t[n - 1] = end(p[n - 2]!, p[n - 1]!, t[n - 2]!);
  return t;
}

const f = (v: number) => Math.round(v * 100) / 100;

/** A smooth line through points (sorted by x). */
export function monotonePath(p: readonly Pt[]): string {
  if (!p.length) return '';
  let d = `M${f(p[0]![0])},${f(p[0]![1])}`;
  if (p.length === 2) return `${d}L${f(p[1]![0])},${f(p[1]![1])}`;
  const t = tangents(p);
  for (let i = 1; i < p.length; i++) {
    const [x0, y0] = p[i - 1]!;
    const [x1, y1] = p[i]!;
    const dx = (x1 - x0) / 3;
    d += `C${f(x0 + dx)},${f(y0 + dx * t[i - 1]!)},${f(x1 - dx)},${f(y1 - dx * t[i]!)},${f(x1)},${f(y1)}`;
  }
  return d;
}

/** Runs of consecutive defined values, as points. */
export function runs(values: readonly (number | undefined)[], x: (i: number) => number, y: (v: number) => number): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  values.forEach((v, i) => {
    if (v === undefined) {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push([x(i), y(v)]);
  });
  if (cur.length) out.push(cur);
  return out;
}

/** Line and filled area (down to `base`) for a series with gaps. */
export function seriesPaths(values: readonly (number | undefined)[], x: (i: number) => number, y: (v: number) => number, base: number): { line: string; area: string } {
  let line = '';
  let area = '';
  for (const r of runs(values, x, y)) {
    if (r.length === 1) continue;
    const l = monotonePath(r);
    line += l;
    area += `${l}L${f(r[r.length - 1]![0])},${f(base)}L${f(r[0]![0])},${f(base)}Z`;
  }
  return { line, area };
}

/** A stepped line (and its area to `mid`): each value holds until the next index. */
export function steppedPaths(values: readonly number[], x: (i: number) => number, y: (v: number) => number, mid: number): { line: string; area: string } {
  if (!values.length) return { line: '', area: '' };
  let line = `M${f(x(0))},${f(y(values[0]!))}`;
  for (let i = 1; i < values.length; i++) line += `L${f(x(i))},${f(y(values[i - 1]!))}L${f(x(i))},${f(y(values[i]!))}`;
  const area = `${line}L${f(x(values.length - 1))},${f(mid)}L${f(x(0))},${f(mid)}Z`;
  return { line, area };
}

/** The position index under a horizontal coordinate on a graph `width` wide showing positions 0..n. */
export function indexAt(px: number, width: number, n: number): number {
  if (width <= 0) return 0;
  return Math.max(0, Math.min(n, Math.round((px / width) * n)));
}
