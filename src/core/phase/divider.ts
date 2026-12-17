import type { Board } from 'chessops/board';
import { SquareSet } from 'chessops/squareSet';
import { tryPositionFromFen } from '../chess/position';

export type Phase = 'opening' | 'middlegame' | 'endgame';

/** Non-pawn, non-king pieces on the board (both sides). */
export function majorsAndMinors(board: Board): number {
  return board.occupied.diff(board.pawn).diff(board.king).size();
}

/** Either side has fewer than four of its own pieces left on its back rank. */
export function backrankSparse(board: Board): boolean {
  const rank1 = SquareSet.fromRank(0);
  const rank8 = SquareSet.fromRank(7);
  return board.white.intersect(rank1).size() < 4 || board.black.intersect(rank8).size() < 4;
}

/**
 * How entangled the armies are. Every 2×2 block of squares is scored: blocks
 * holding pieces of both colours score for contact, and blocks holding only one
 * colour score for how deep that colour has advanced into the opponent's half.
 * Our own measure, in the spirit of the Lichess divider.
 */
export function mixedness(board: Board): number {
  let score = 0;
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 7; x++) {
      let w = 0;
      let b = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const sq = (y + dy) * 8 + x + dx;
        const c = board.getColor(sq);
        if (c === 'white') w++;
        else if (c === 'black') b++;
      }
      if (w && b) score += 4 + 2 * (w + b) + (y >= 2 && y <= 4 ? 4 : 0);
      else if (w) score += y >= 3 ? w * (y - 2) * 2 : 0;
      else if (b) score += y <= 3 ? b * (4 - y) * 2 : 0;
    }
  }
  return score;
}

export const MIXEDNESS_THRESHOLD = 120;
export const MIDDLEGAME_PIECES = 10;
export const ENDGAME_PIECES = 6;

export function isMiddlegame(board: Board): boolean {
  return majorsAndMinors(board) <= MIDDLEGAME_PIECES || backrankSparse(board) || mixedness(board) > MIXEDNESS_THRESHOLD;
}

export function isEndgame(board: Board): boolean {
  return majorsAndMinors(board) <= ENDGAME_PIECES;
}

export interface PhaseDivision {
  /** Index of the first position (ply index before the move) in the middlegame. */
  middlegameStart?: number;
  /** Index of the first position in the endgame. */
  endgameStart?: number;
}

/** Split a game, given its positions 0..N as FENs, into phases. */
export function dividePhases(fens: readonly string[]): PhaseDivision {
  let mid: number | undefined;
  let end: number | undefined;
  for (let i = 0; i < fens.length; i++) {
    const pos = tryPositionFromFen(fens[i]!);
    if (!pos) continue;
    if (mid === undefined && isMiddlegame(pos.board)) mid = i;
    if (end === undefined && isEndgame(pos.board)) {
      end = i;
      break;
    }
  }
  if (end !== undefined && (mid === undefined || mid > end)) mid = end;
  return { middlegameStart: mid, endgameStart: end };
}

export function phaseOf(index: number, d: PhaseDivision): Phase {
  if (d.endgameStart !== undefined && index >= d.endgameStart) return 'endgame';
  if (d.middlegameStart !== undefined && index >= d.middlegameStart) return 'middlegame';
  return 'opening';
}
