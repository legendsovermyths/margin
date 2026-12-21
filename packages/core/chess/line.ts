import type { Position } from 'chessops/chess';
import { parseSquare } from 'chessops/util';
import { materialFor } from './material';
import type { Role } from 'chessops/types';
import { legalMoveFromUci, pvPositions, tryPositionFromFen } from './position';
import { see } from './see';

export function isCaptureMove(pos: Position, uci: string): boolean {
  const m = legalMoveFromUci(pos, uci);
  if (!m) return false;
  const target = pos.board.get(m.to);
  if (target && target.color !== pos.turn) return true;
  return pos.board.getRole(m.from) === 'pawn' && pos.epSquare === m.to;
}

/** The piece `uci` captures from `fen` (en passant included), or null for a quiet move. */
export function capturedRole(fen: string, uci: string): Role | null {
  const pos = tryPositionFromFen(fen);
  const m = pos && legalMoveFromUci(pos, uci);
  if (!pos || !m) return null;
  const target = pos.board.get(m.to);
  if (target && target.color !== pos.turn) return target.role;
  return pos.board.getRole(m.from) === 'pawn' && pos.epSquare === m.to ? 'pawn' : null;
}

export interface SettledLine {
  /** Material change for the side to move at `fen`, once captures stop (points). */
  net: number;
  /** Number of plies of `moves` played before settling. */
  plies: number;
  /** The settled position. */
  final?: Position;
}

/**
 * Play `moves` from `fen` and measure the material change for the side to move,
 * stopping at the first position (after at least one reply) where the next
 * move in the line is not a capture, or after `maxPlies`.
 */
export function settledMaterial(fen: string, moves: readonly string[], maxPlies = 10): SettledLine {
  const line = pvPositions(fen, moves, maxPlies);
  const start = line[0];
  if (!start) return { net: 0, plies: 0, final: undefined };
  const side = start.turn;
  const m0 = materialFor(start, side);
  let idx = line.length - 1;
  for (let j = 2; j < line.length; j++) {
    const next = moves[j];
    if (!next || !isCaptureMove(line[j]!, next)) {
      idx = j;
      break;
    }
  }
  return { net: materialFor(line[idx]!, side) - m0, plies: idx, final: line[idx] };
}

/**
 * Material change for the side to move at `fen` over an engine line: play at
 * least `minPlies` of it (or all of it, if shorter), carry on while the line
 * keeps capturing, and if it ends on a capture, let the side to move take back
 * what a static exchange says it should. Unlike settledMaterial, a quiet move
 * in the middle (a pin, a threat) doesn't stop the count, so "pin the queen,
 * then take it" counts the queen.
 */
export function lineMaterial(fen: string, moves: readonly string[], minPlies = 8): SettledLine {
  const line = pvPositions(fen, moves, moves.length);
  const start = line[0];
  if (!start) return { net: 0, plies: 0, final: undefined };
  const side = start.turn;
  const m0 = materialFor(start, side);
  let idx = Math.min(minPlies, line.length - 1);
  while (idx < line.length - 1 && isCaptureMove(line[idx]!, moves[idx]!)) idx++;
  const final = line[idx]!;
  let net = materialFor(final, side) - m0;
  const last = idx > 0 ? moves[idx - 1] : undefined;
  if (last && isCaptureMove(line[idx - 1]!, last)) {
    const sq = parseSquare(last.slice(2, 4))!;
    const back = see(final.board, sq, final.turn);
    net += final.turn === side ? back : -back;
  }
  return { net, plies: idx, final };
}
