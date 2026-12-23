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
 * Lichess's score for one 2×2 block holding `white` and `black` pieces, `y`
 * being its lower rank (1–7). Together these say how entangled the armies are.
 * From scalachess's Divider, MIT licence, © 2012–2014 Thibault Duplessis.
 */
function blockScore(y: number, white: number, black: number): number {
  switch (white * 10 + black) {
    case 1: return 1 + y;
    case 2: return y < 6 ? 2 + (6 - y) : 0;
    case 3:
    case 4: return y < 7 ? 3 + (7 - y) : 0;
    case 10: return 1 + (8 - y);
    case 11: return 5 + Math.abs(4 - y);
    case 12: return 4 + (7 - y);
    case 13: return 5 + (7 - y);
    case 20: return y > 2 ? 2 + (y - 2) : 0;
    case 21: return 4 + (y - 1);
    case 22: return 7;
    case 30:
    case 40: return y > 1 ? 3 + (y - 1) : 0;
    case 31: return 5 + (y - 1);
    default: return 0;
  }
}

export function mixedness(board: Board): number {
  let score = 0;
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 7; x++) {
      let w = 0;
      let b = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const c = board.getColor((y + dy) * 8 + x + dx);
        if (c === 'white') w++;
        else if (c === 'black') b++;
      }
      score += blockScore(y + 1, w, b);
    }
  }
  return score;
}

export const MIXEDNESS_THRESHOLD = 150;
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

/** Split a game, given its positions 0..N as FENs, into phases, at the same moves as Lichess. */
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
