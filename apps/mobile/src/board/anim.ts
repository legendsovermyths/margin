import type { Placement } from './fen';
import type { PieceCode } from './pieces/types';

export interface AnimPlan {
  /** Pieces that slide: `to` holds a piece that was on `from` in the previous position. */
  moves: { from: number; to: number; code: PieceCode }[];
  /** Pieces that disappeared without a match (captures, promoted pawns); they fade where they stood. */
  fades: { sq: number; code: PieceCode }[];
}

function distSq(a: number, b: number): number {
  const df = (a & 7) - (b & 7);
  const dr = (a >> 3) - (b >> 3);
  return df * df + dr * dr;
}

/**
 * chessground's plan: every piece that appeared is matched to the nearest piece of the same kind
 * that disappeared, and slides from there. Unmatched disappearances fade out.
 */
export function computeAnimPlan(prev: Placement, next: Placement): AnimPlan {
  const missing: { sq: number; code: PieceCode }[] = [];
  const appeared: { sq: number; code: PieceCode }[] = [];
  for (let sq = 0; sq < 64; sq++) {
    const p = prev[sq];
    const n = next[sq];
    if (p === n) continue;
    if (p) missing.push({ sq, code: p });
    if (n) appeared.push({ sq, code: n });
  }
  const moves: AnimPlan['moves'] = [];
  for (const a of appeared) {
    let best = -1;
    for (let i = 0; i < missing.length; i++) {
      if (missing[i].code !== a.code) continue;
      if (best < 0 || distSq(missing[i].sq, a.sq) < distSq(missing[best].sq, a.sq)) best = i;
    }
    if (best >= 0) {
      moves.push({ from: missing[best].sq, to: a.sq, code: a.code });
      missing.splice(best, 1);
    }
  }
  return { moves, fades: missing };
}
