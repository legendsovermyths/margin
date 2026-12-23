import type { Board } from 'chessops/board';
import { bishopAttacks, kingAttacks, knightAttacks, pawnAttacks, rookAttacks } from 'chessops/attacks';
import { SquareSet } from 'chessops/squareSet';
import type { Color as CColor, Role, Square } from 'chessops/types';

/** Exchange values; the king is effectively infinite so it never captures into a defended square. */
const SEE_VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 1000 };

export function attackersTo(board: Board, sq: Square, color: CColor, occupied: SquareSet = board.occupied): SquareSet {
  const own = board[color];
  return own
    .intersect(
      pawnAttacks(color === 'white' ? 'black' : 'white', sq)
        .intersect(board.pawn)
        .union(knightAttacks(sq).intersect(board.knight))
        .union(kingAttacks(sq).intersect(board.king))
        .union(bishopAttacks(sq, occupied).intersect(board.bishop.union(board.queen)))
        .union(rookAttacks(sq, occupied).intersect(board.rook.union(board.queen))),
    )
    .intersect(occupied);
}

function leastValuable(board: Board, set: SquareSet): Square | undefined {
  let best: Square | undefined;
  let bestVal = Infinity;
  for (const sq of set) {
    const v = SEE_VALUE[board.getRole(sq)!];
    if (v < bestVal) {
      bestVal = v;
      best = sq;
    }
  }
  return best;
}

/**
 * Static exchange evaluation: material `attacker` nets by starting a capture
 * sequence on `sq` (both sides may stop at any point). 0 when `attacker`
 * cannot or should not capture. Pins and checks are ignored, as is usual for SEE;
 * leave pieces that may not capture out with `except`.
 */
export function see(board: Board, sq: Square, attacker: CColor, except: SquareSet = SquareSet.empty()): number {
  const target = board.getRole(sq);
  if (!target || board.getColor(sq) === attacker) return 0;
  let occupied = board.occupied;
  let side: CColor = attacker;
  let from = leastValuable(board, attackersTo(board, sq, side, occupied).diff(except));
  if (from === undefined) return 0;
  const gain: number[] = [SEE_VALUE[target]];
  let onSquare = SEE_VALUE[board.getRole(from)!];
  let d = 0;
  for (;;) {
    d++;
    gain[d] = onSquare - gain[d - 1]!;
    if (Math.max(-gain[d - 1]!, gain[d]!) < 0) break;
    occupied = occupied.without(from!);
    side = side === 'white' ? 'black' : 'white';
    from = leastValuable(board, attackersTo(board, sq, side, occupied).diff(except));
    if (from === undefined) break;
    onSquare = SEE_VALUE[board.getRole(from)!];
  }
  while (--d > 0) gain[d - 1] = -Math.max(-gain[d - 1]!, gain[d]!);
  return Math.max(0, gain[0]!);
}

export interface HangingPiece {
  square: Square;
  role: Role;
  /** Material the opponent nets by capturing (SEE). */
  loss: number;
}

/** Pieces of `color` that the opponent can win by capture right now (SEE > 0). Kings excluded. */
export function hangingPieces(board: Board, color: CColor): HangingPiece[] {
  const opp: CColor = color === 'white' ? 'black' : 'white';
  const out: HangingPiece[] = [];
  for (const sq of board[color].diff(board.king)) {
    const loss = see(board, sq, opp);
    if (loss > 0) out.push({ square: sq, role: board.getRole(sq)!, loss });
  }
  return out.sort((a, b) => b.loss - a.loss);
}
