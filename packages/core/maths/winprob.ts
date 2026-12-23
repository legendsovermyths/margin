import type { Color, EngineEval, EngineLine } from '../types';

/** Logistic constant fitted by Lichess on rated games (re-implemented). */
export const WIN_K = 0.00368208;
export const CP_CLAMP = 1000;

/** Shape of the centipawn → win% curve: logistic slope and the score beyond which it stops rising. */
export interface WinCurve {
  k: number;
  clamp: number;
}

/** The Lichess curve: used for accuracy, graphs and strict grading. */
export const LICHESS_CURVE: WinCurve = { k: WIN_K, clamp: CP_CLAMP };

/** 600 and 2000 on chess.com, on the Lichess scale. */
const CURVE_HALF = 1077;
const CURVE_FULL = 2208;

/**
 * The curve used to grade a player of `rating` (Lichess scale). From about 2200
 * up it is the Lichess curve. Below, it flattens linearly to half the slope
 * (and a ±15-pawn clamp) at about 1080, which is 600 on chess.com: weaker
 * players convert big advantages less reliably, so small slips cost them less
 * and a piece lost in a "lost" position still costs something. Slopes fitted to
 * the results of 251,204 rapid games agree with it to within about 6% from
 * 1000 to 2300.
 */
export function curveForRating(rating: number | undefined): WinCurve {
  if (!rating || rating >= CURVE_FULL) return LICHESS_CURVE;
  const t = Math.max(0, (rating - CURVE_HALF) / (CURVE_FULL - CURVE_HALF));
  return { k: WIN_K * (0.5 + 0.5 * t), clamp: CP_CLAMP + 500 * (1 - t) };
}

/** Win percentage (0..100) for the side the centipawn score favours positively. */
export function winPctFromCp(cp: number, curve: WinCurve = LICHESS_CURVE): number {
  const c = Math.max(-curve.clamp, Math.min(curve.clamp, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-curve.k * c)) - 1);
}

/** Win% from White's point of view for one engine line. Mate is decisive (0 or 100). */
export function lineWinWhite(line: EngineLine, curve: WinCurve = LICHESS_CURVE): number {
  if (line.mateWhite !== undefined) return line.mateWhite > 0 ? 100 : 0;
  const cp = line.cpWhite ?? 0;
  // A checkmated position (sentinel score) is decided, not merely "+10".
  if (Math.abs(cp) >= DECIDED_CP) return cp > 0 ? 100 : 0;
  return winPctFromCp(cp, curve);
}

/** Scores at or beyond this mean the game is over on the board (checkmate). */
export const DECIDED_CP = 50_000;

/**
 * White's win% as Lichess's accuracy counts it: a mate is the highest score on
 * the curve (±10 pawns), not a certainty.
 */
export function accuracyWinWhite(ev: EngineEval): number {
  const l = ev.lines[0];
  if (!l) return 50;
  return winPctFromCp(l.mateWhite !== undefined ? Math.sign(l.mateWhite) * CP_CLAMP : (l.cpWhite ?? 0));
}

/** Win% for White from the best line of an evaluation. */
export function evalWinWhite(ev: EngineEval, curve: WinCurve = LICHESS_CURVE): number {
  const l = ev.lines[0];
  return l ? lineWinWhite(l, curve) : 50;
}

/** Convert a White-relative win% to the given side's point of view. */
export function forSide(winWhite: number, side: Color): number {
  return side === 'w' ? winWhite : 100 - winWhite;
}

/** Centipawns (White PoV) of a line, mate mapped to ±10000 for sorting/graphs. */
export function lineCpWhite(line: EngineLine): number {
  if (line.mateWhite !== undefined) return line.mateWhite > 0 ? 10_000 - line.mateWhite : -10_000 - line.mateWhite;
  return line.cpWhite ?? 0;
}

/** Human eval text in pawns from White's point of view: "+1.4", "−0.3", "#3", "#−2", "0.0". */
export function formatEval(line: EngineLine | undefined): string {
  if (!line) return '–';
  if (line.mateWhite !== undefined) return line.mateWhite > 0 ? `#${line.mateWhite}` : `#−${Math.abs(line.mateWhite)}`;
  const cp = line.cpWhite ?? 0;
  if (Math.abs(cp) >= 50_000) return cp > 0 ? '1–0' : '0–1';
  const p = cp / 100;
  if (Math.abs(p) < 0.05) return '0.0';
  return `${p > 0 ? '+' : '−'}${Math.abs(p).toFixed(1)}`;
}
