// Shape list logic and chessground's arrow/circle geometry. Geometry functions may run on the UI thread.
import { squareCenter } from './geometry';
import type { Shape } from './types';

export function sameShapeTarget(a: Shape, b: Shape): boolean {
  return a.orig === b.orig && a.dest === b.dest;
}

/**
 * chessground's rule for drawing: a shape on the same squares as an existing one removes it;
 * if the brush differs, the new one takes its place.
 */
export function toggleShape(shapes: readonly Shape[], cur: Shape): Shape[] {
  const similar = shapes.find((s) => sameShapeTarget(s, cur));
  const rest = shapes.filter((s) => !sameShapeTarget(s, cur));
  return !similar || similar.brush !== cur.brush ? [...rest, cur] : rest;
}

/** Arrows ending on a square that another arrow also ends on are shortened (chessground). */
export function arrowDestCounts(shapes: readonly Shape[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of shapes) if (s.dest && s.dest !== s.orig) m.set(s.dest, (m.get(s.dest) ?? 0) + 1);
  return m;
}

export function isKnightMove(orig: number, dest: number): boolean {
  'worklet';
  const df = Math.abs((dest & 7) - (orig & 7));
  const dr = Math.abs((dest >> 3) - (orig >> 3));
  return (df === 1 && dr === 2) || (df === 2 && dr === 1);
}

export interface ArrowGeometry {
  kind: 'arrow';
  /** Polyline points x0, y0, x1, y1, … */
  line: number[];
  width: number;
  /** Arrowhead triangle x0, y0, x1, y1, x2, y2. */
  head: number[];
}

export interface CircleGeometry {
  kind: 'circle';
  cx: number;
  cy: number;
  r: number;
  width: number;
}

/**
 * Geometry for one shape on a board with square size `s`. `lineWidth` is the brush width in
 * 64ths of a square; `current` is the shape being drawn (slightly thinner, as in chessground).
 * `knightL` draws knight moves as the desktop's L-shaped arrow (long leg first).
 */
export function shapeGeometry(
  orig: number,
  dest: number,
  white: boolean,
  s: number,
  lineWidth: number,
  current: boolean,
  shorten: boolean,
  knightL: boolean,
): ArrowGeometry | CircleGeometry {
  'worklet';
  const a = squareCenter(orig, white, s);
  if (dest < 0 || dest === orig) {
    const outer = (4 / 64) * s;
    return { kind: 'circle', cx: a.x, cy: a.y, r: s / 2 - outer / 2, width: ((current ? 3 : 4) / 64) * s };
  }
  const b = squareCenter(dest, white, s);
  if (knightL && isKnightMove(orig, dest)) {
    // desktop lib/arrows.ts, scaled from 100 units per square
    const horizontalFirst = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
    const cx = horizontalFirst ? b.x : a.x;
    const cy = horizontalFirst ? a.y : b.y;
    const len = Math.hypot(b.x - cx, b.y - cy);
    const ux = (b.x - cx) / len;
    const uy = (b.y - cy) / len;
    const tipX = b.x - ux * 0.06 * s;
    const tipY = b.y - uy * 0.06 * s;
    const baseX = tipX - ux * 0.26 * s;
    const baseY = tipY - uy * 0.26 * s;
    const w = 0.2 * s;
    return {
      kind: 'arrow',
      line: [a.x, a.y, cx, cy, baseX, baseY],
      width: 0.15 * s * (lineWidth / 10) * (current ? 0.85 : 1),
      head: [tipX, tipY, baseX - uy * w, baseY + ux * w, baseX + uy * w, baseY - ux * w],
    };
  }
  // chessground: the line stops `margin` short of the target centre; the marker
  // (M0,0 V4 L3,2 Z in stroke-width units, refX 2.05, refY 2) sits on the line end.
  const margin = ((shorten && !current ? 20 : 10) / 64) * s;
  const w = ((lineWidth * (current ? 0.85 : 1)) / 64) * s;
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const ex = b.x - ux * margin;
  const ey = b.y - uy * margin;
  const bx = ex - ux * 2.05 * w;
  const by = ey - uy * 2.05 * w;
  return {
    kind: 'arrow',
    line: [a.x, a.y, ex, ey],
    width: w,
    head: [ex + ux * 0.95 * w, ey + uy * 0.95 * w, bx - uy * 2 * w, by + ux * 2 * w, bx + uy * 2 * w, by - ux * 2 * w],
  };
}

export function shapeOpacity(opacity: number, current: boolean): number {
  'worklet';
  return current ? opacity * 0.9 : opacity;
}
