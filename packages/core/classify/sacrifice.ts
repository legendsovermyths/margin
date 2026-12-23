import type { Role } from 'chessops/types';
import { PIECE_VALUE } from '../chess/material';
import { settledMaterial } from '../chess/line';
import { legalMoveFromUci, tryPositionFromFen } from '../chess/position';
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
 * Decide whether a move gives up material: either the opponent's reply takes
 * a piece and the engine line leaves the mover down at least 2 points once
 * captures settle, or the move leaves a piece en prise (SEE ≥ 2 net) and the
 * line doesn't win it back with interest.
 *
 * Material that every other line loses too (`others`, the engine's other
 * choices) was going anyway, so losing it is no sacrifice.
 */
export function detectSacrifice(fenBefore: string, uci: string, pvAfter: readonly string[], others: readonly (readonly string[])[] = []): SacrificeResult {
  const none: SacrificeResult = { isSacrifice: false, settledNet: 0, offered: 0, pvPlies: 0 };
  const before = tryPositionFromFen(fenBefore);
  if (!before) return none;
  const move = legalMoveFromUci(before, uci);
  if (!move) return none;
  const mover = before.turn;
  const opp = mover === 'white' ? 'black' : 'white';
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
  const settled = settledMaterial(fenBefore, [uci, ...pvAfter], MAX_PV + 1);
  const settledNet = settled.net;
  // A real sacrifice gives up a piece (or the exchange), not just pawns.
  const piecePoints = (p: typeof before) => {
    const b = p.board;
    return 3 * (b.pieces(mover, 'knight').size() + b.pieces(mover, 'bishop').size()) + 5 * b.pieces(mover, 'rook').size() + 9 * b.pieces(mover, 'queen').size();
  };
  const pieceGiven = settled.final ? piecePoints(before) - piecePoints(settled.final) >= 3 : false;
  // The piece goes on the opponent's next move; one given up later in the line is a later move's idea.
  const reply = pvAfter[0] ? legalMoveFromUci(after, pvAfter[0]) : undefined;
  const taken = reply && after.board.getColor(reply.to) === mover ? after.board.getRole(reply.to)! : undefined;
  const takenNow = !!taken && PIECE_VALUE[taken] >= 3;
  const elsewhere = Math.max(...others.map((pv) => settledMaterial(fenBefore, pv, MAX_PV + 1).net), -Infinity);
  const lostAnyway = others.length > 0 && settledNet > elsewhere - 2;
  const isSacrifice = (settledNet <= -2 && pieceGiven && takenNow && !lostAnyway) || (offered >= 2 && settledNet <= 0);
  return { isSacrifice, settledNet, offered, piece, pvPlies: Math.max(0, settled.plies - 1) };
}
