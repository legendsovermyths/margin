import { settledMaterial } from '../chess/line';

/** Material outcome of the move played against the engine's best line, for the mover (points). */
export interface MaterialSwing {
  /** Material change after the move and the engine's reply line, once captures stop. */
  played: number;
  /** The same after the engine's best line. */
  best: number;
  /** How much more the move played gives away than the best line (best − played). */
  gap: number;
}

/**
 * Settle both lines from the position before the move: the move played followed
 * by the engine's reply line, and the engine's best line. A piece that is
 * simply traded counts as nothing; a piece left to be taken counts in full.
 */
export function materialSwing(fenBefore: string, uci: string, bestPv: readonly string[], replyPv: readonly string[]): MaterialSwing {
  const played = settledMaterial(fenBefore, [uci, ...replyPv], 11).net;
  const best = bestPv.length && bestPv[0] !== uci ? settledMaterial(fenBefore, bestPv, 11).net : played;
  return { played, best, gap: best - played };
}
