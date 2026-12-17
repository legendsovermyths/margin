import type { Color, EngineEval, EngineLine } from '@shared/types';

/** Logistic constant fitted by Lichess on rated games (re-implemented). */
export const WIN_K = 0.00368208;
export const CP_CLAMP = 1000;

/** Win percentage (0..100) for the side the centipawn score favours positively. */
export function winPctFromCp(cp: number): number {
  const c = Math.max(-CP_CLAMP, Math.min(CP_CLAMP, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-WIN_K * c)) - 1);
}

/** Win% from White's point of view for one engine line. Mate is decisive (0 or 100). */
export function lineWinWhite(line: EngineLine): number {
  if (line.mateWhite !== undefined) return line.mateWhite > 0 ? 100 : 0;
  const cp = line.cpWhite ?? 0;
  // A checkmated position (sentinel score) is decided, not merely "+10".
  if (Math.abs(cp) >= DECIDED_CP) return cp > 0 ? 100 : 0;
  return winPctFromCp(cp);
}

/** Scores at or beyond this mean the game is over on the board (checkmate). */
export const DECIDED_CP = 50_000;

/** Win% for White from the best line of an evaluation. */
export function evalWinWhite(ev: EngineEval): number {
  const l = ev.lines[0];
  return l ? lineWinWhite(l) : 50;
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
