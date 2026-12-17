import type { Position } from 'chessops/chess';
import type { Role } from 'chessops/types';
import { PIECE_VALUE, materialFor } from '../chess/material';
import { legalMoveFromUci, pvPositions, tryPositionFromFen } from '../chess/position';
import { see } from '../chess/see';

export interface SacrificeResult {
  isSacrifice: boolean;
  /** Material change for the mover once the PV settles (negative = gave material). */
  settledNet: number;
  /** Largest material the opponent could win by capture right after the move, net of what the move captured. */
  offered: number;
  /** The piece left en prise, if any. */
  piece?: { role: Role; square: number };
  pvPlies: number;
}

const MAX_PV = 8;

/**
 * Decide whether a move gives up material: either the engine line shows the
 * mover down at least 2 points once captures settle, or the move leaves a piece
 * en prise (SEE ≥ 2 net) and the line doesn't win it back with interest.
 */
export function detectSacrifice(fenBefore: string, uci: string, pvAfter: readonly string[]): SacrificeResult {
  const none: SacrificeResult = { isSacrifice: false, settledNet: 0, offered: 0, pvPlies: 0 };
  const before = tryPositionFromFen(fenBefore);
  if (!before) return none;
  const move = legalMoveFromUci(before, uci);
  if (!move) return none;
  const mover = before.turn;
  const opp = mover === 'white' ? 'black' : 'white';
  const m0 = materialFor(before, mover);
  const capturedRole = before.board.getRole(move.to);
  const captured = capturedRole && before.board.getColor(move.to) === opp ? PIECE_VALUE[capturedRole] : 0;

  const after = before.clone();
  after.play(move);

  // Static: what can the opponent win immediately?
  let offered = 0;
  let piece: SacrificeResult['piece'];
  for (const sq of after.board[mover].diff(after.board.king).diff(after.board.pawn)) {
    const loss = see(after.board, sq, opp);
    if (loss <= 0) continue;
    const isMoved = sq === move.to;
    // For other pieces, only count newly abandoned ones.
    const fromSq = [...before.board[mover]].find((s) => s === sq);
    const wasHanging = !isMoved && fromSq !== undefined ? see(before.board, sq, opp) : 0;
    const net = isMoved ? loss - captured : loss - wasHanging;
    if (net > offered) {
      offered = net;
      piece = { role: after.board.getRole(sq)!, square: sq };
    }
  }

  // Dynamic: follow the PV until the captures stop.
  const line = pvPositions(fenBefore, [uci, ...pvAfter], MAX_PV + 1);
  let settledIdx = line.length - 1;
  for (let j = 2; j < line.length; j++) {
    // line[j] is after PV move j-1 (opponent has replied at least once at j=2).
    const nextUci = j - 1 < pvAfter.length ? pvAfter[j - 1] : undefined;
    const nextIsCapture = nextUci ? isCapture(line[j]!, nextUci) : false;
    if (!nextIsCapture) {
      settledIdx = j;
      break;
    }
  }
  const settled = line[settledIdx];
  const settledNet = settled ? materialFor(settled, mover) - m0 : 0;
  const isSacrifice = settledNet <= -2 || (offered >= 2 && settledNet <= 0);
  return { isSacrifice, settledNet, offered, piece, pvPlies: Math.max(0, settledIdx - 1) };
}

function isCapture(pos: Position, uci: string): boolean {
  const m = legalMoveFromUci(pos, uci);
  if (!m) return false;
  const target = pos.board.get(m.to);
  if (target && target.color !== pos.turn) return true;
  // En passant
  return pos.board.getRole(m.from) === 'pawn' && pos.epSquare === m.to;
}
