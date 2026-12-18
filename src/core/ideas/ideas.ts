import type { Chess } from 'chessops/chess';
import { attacks } from 'chessops/attacks';
import { SquareSet } from 'chessops/squareSet';
import type { Color as CColor, Role, Square } from 'chessops/types';
import { makeSquare } from 'chessops/util';
import type { Color } from '@shared/types';
import { PIECE_VALUE } from '../chess/material';
import { legalMoveFromUci, tryPositionFromFen } from '../chess/position';
import { see } from '../chess/see';
import type { Phase } from '../phase/divider';

/**
 * Everyday chess ideas a move carries, detected from the board alone. Each
 * idea states what happened (a knight left home, the king castled); whether
 * the move was wise is the engine's call, never the idea's.
 */
export type IdeaKind =
  | 'develops'
  | 'castles'
  | 'centre-pawn'
  | 'blocks-centre-pawn'
  | 'early-queen'
  | 'moves-twice'
  | 'king-walk'
  | 'attacks'
  | 'defends'
  | 'retreats'
  | 'trades'
  | 'passed-pawn'
  | 'king-active';

export interface IdeaPiece {
  role: Role;
  square: string;
}

export interface Idea {
  kind: IdeaKind;
  /** The piece that moved (on its new square). */
  piece?: IdeaPiece;
  /** The other piece involved: attacked, protected, traded for, or the blocked pawn. */
  target?: IdeaPiece;
  /** Castling side. */
  wing?: 'king' | 'queen';
  /** For passed pawns: newly created, or an existing passer pushed. */
  fresh?: boolean;
  /** Whether the idea itself is generally helpful (good), harmful (bad) or neither. */
  polarity: 'good' | 'bad' | 'neutral';
}

export interface IdeaInput {
  fenBefore: string;
  uci: string;
  san: string;
  color: Color;
  moveNumber: number;
  phase: Phase;
  /** UCI of this side's earlier moves in the game, oldest first. */
  ownEarlierUci: readonly string[];
  /** The engine's best reply after the move (UCI), to recognise trades. */
  replyUci?: string;
}

const HOME_MINORS: Record<CColor, [Square, Role][]> = {
  white: [
    [1, 'knight'],
    [6, 'knight'],
    [2, 'bishop'],
    [5, 'bishop'],
  ],
  black: [
    [57, 'knight'],
    [62, 'knight'],
    [58, 'bishop'],
    [61, 'bishop'],
  ],
};
const CENTRE: Square[] = [27, 28, 35, 36]; // d4 e4 d5 e5

const opp = (c: CColor): CColor => (c === 'white' ? 'black' : 'white');
const ref = (pos: Chess, sq: Square): IdeaPiece => ({ role: pos.board.getRole(sq)!, square: makeSquare(sq) });
const rankOf = (sq: Square) => sq >> 3;
const fileOfSq = (sq: Square) => sq & 7;
const centreDistance = (sq: Square) => Math.min(...CENTRE.map((c) => Math.max(Math.abs(fileOfSq(c) - fileOfSq(sq)), Math.abs(rankOf(c) - rankOf(sq)))));

/** Minor pieces of `color` still on their home squares. */
export function minorsAtHome(pos: Chess, color: CColor): number {
  return HOME_MINORS[color].filter(([sq, role]) => {
    const p = pos.board.get(sq);
    return !!p && p.role === role && p.color === color;
  }).length;
}

function isPassed(pos: Chess, sq: Square, color: CColor): boolean {
  const f = fileOfSq(sq);
  const r = rankOf(sq);
  for (const e of pos.board.pieces(opp(color), 'pawn')) {
    if (Math.abs(fileOfSq(e) - f) > 1) continue;
    if (color === 'white' ? rankOf(e) > r : rankOf(e) < r) return false;
  }
  return true;
}

/** Can the opponent of the piece on `sq` win it by capture (net of at least 2 points)? */
const winnable = (pos: Chess, sq: Square, owner: CColor) => see(pos.board, sq, opp(owner)) >= 2;

export function detectIdeas(i: IdeaInput): Idea[] {
  const before = tryPositionFromFen(i.fenBefore);
  if (!before) return [];
  const move = legalMoveFromUci(before, i.uci);
  if (!move) return [];
  const me = before.turn;
  const moved = before.board.get(move.from);
  if (!moved) return [];
  const after = before.clone();
  after.play(move);
  const out: Idea[] = [];
  const add = (idea: Idea) => out.push(idea);
  const isCastle = i.san.startsWith('O-O');
  const captured = before.board.get(move.to);
  const isCapture = !!captured && captured.color !== me;
  const toSq = isCastle ? (after.board.kingOf(me) ?? move.to) : move.to;
  const opening = i.phase === 'opening';
  const queensOn = after.board.pieces('white', 'queen').nonEmpty() && after.board.pieces('black', 'queen').nonEmpty();

  if (isCastle) add({ kind: 'castles', wing: i.san.startsWith('O-O-O') ? 'queen' : 'king', polarity: 'good' });

  // Development: a knight or bishop leaves its home square in the opening.
  if ((moved.role === 'knight' || moved.role === 'bishop') && opening && HOME_MINORS[me].some(([sq, r]) => sq === move.from && r === moved.role)) {
    add({ kind: 'develops', piece: ref(after, toSq), polarity: 'good' });
  }

  // First push of the d- or e-pawn two squares into the centre.
  const startRank = me === 'white' ? 1 : 6;
  const centreRank = me === 'white' ? 3 : 4;
  if (moved.role === 'pawn' && opening && rankOf(move.from) === startRank && rankOf(move.to) === centreRank && (fileOfSq(move.to) === 3 || fileOfSq(move.to) === 4)) {
    add({ kind: 'centre-pawn', piece: ref(after, toSq), polarity: 'good' });
  }

  // A piece parked directly in front of its own unmoved d- or e-pawn.
  if (moved.role !== 'pawn' && moved.role !== 'king' && !isCastle && i.phase !== 'endgame') {
    const f = fileOfSq(toSq);
    if ((f === 3 || f === 4) && rankOf(toSq) === (me === 'white' ? 2 : 5)) {
      const pawnSq = toSq + (me === 'white' ? -8 : 8);
      const pawn = after.board.get(pawnSq);
      if (pawn && pawn.role === 'pawn' && pawn.color === me) add({ kind: 'blocks-centre-pawn', piece: ref(after, toSq), target: ref(after, pawnSq), polarity: 'bad' });
    }
  }

  // The queen out early while the minor pieces are still at home.
  if (moved.role === 'queen' && i.moveNumber <= 6 && !isCapture && minorsAtHome(after, me) >= 2) {
    add({ kind: 'early-queen', piece: ref(after, toSq), polarity: 'bad' });
  }

  // The same piece again in the opening, for no tactical reason.
  const escaping = winnable(before, move.from, me);
  if (
    opening &&
    moved.role !== 'pawn' &&
    moved.role !== 'king' &&
    !isCastle &&
    !isCapture &&
    !after.isCheck() &&
    !escaping &&
    i.ownEarlierUci.some((u) => u.slice(2, 4) === makeSquare(move.from)) &&
    minorsAtHome(after, me) >= 2
  ) {
    add({ kind: 'moves-twice', piece: ref(after, toSq), polarity: 'bad' });
  }

  // A king step that gives up castling, before the endgame, with queens on and no check.
  const rights = before.castles.castlingRights.intersect(SquareSet.backrank(me));
  if (moved.role === 'king' && !isCastle && i.phase !== 'endgame' && queensOn && rights.nonEmpty() && !before.isCheck()) {
    add({ kind: 'king-walk', piece: ref(after, toSq), polarity: 'bad' });
  }

  // The moved piece now attacks something it can win, or something worth more than itself.
  if (!isCastle && moved.role !== 'king') {
    let best: { sq: Square; value: number } | undefined;
    for (const t of attacks(after.board.get(toSq)!, toSq, after.board.occupied).intersect(after.board[opp(me)])) {
      const role = after.board.getRole(t)!;
      if (role === 'king' || role === 'pawn') continue;
      if (see(after.board, t, me) <= 0 && PIECE_VALUE[role] <= PIECE_VALUE[moved.role]) continue;
      if (!best || PIECE_VALUE[role] > best.value) best = { sq: t, value: PIECE_VALUE[role] };
    }
    if (best) add({ kind: 'attacks', piece: ref(after, toSq), target: ref(after, best.sq), polarity: 'good' });
  }

  // Taking a piece out of danger, or covering one that was en prise.
  if (!isCapture && !isCastle) {
    if (moved.role !== 'pawn' && moved.role !== 'king' && escaping && !winnable(after, toSq, me)) {
      add({ kind: 'retreats', piece: ref(after, toSq), polarity: 'good' });
    } else {
      for (const sq of before.board[me].diff(before.board.king).diff(before.board.pawn)) {
        if (sq === move.from || !winnable(before, sq, me)) continue;
        if (after.board.get(sq)?.color === me && !winnable(after, sq, me)) {
          add({ kind: 'defends', piece: ref(after, toSq), target: ref(after, sq), polarity: 'good' });
          break;
        }
      }
    }
  }

  // An even capture that the engine expects to be taken back on the same square.
  if (isCapture && captured.role !== 'pawn' && moved.role !== 'king' && i.replyUci?.slice(2, 4) === makeSquare(move.to)) {
    if (PIECE_VALUE[captured.role] === PIECE_VALUE[moved.role]) {
      add({ kind: 'trades', piece: { role: moved.role, square: makeSquare(move.to) }, target: { role: captured.role, square: makeSquare(move.to) }, polarity: 'neutral' });
    }
  }

  // Passed pawns, outside the opening.
  if (moved.role === 'pawn' && !opening && !move.promotion && isPassed(after, move.to, me)) {
    add({ kind: 'passed-pawn', piece: ref(after, move.to), fresh: !isPassed(before, move.from, me), polarity: 'good' });
  }

  // The king walking to the centre in a queenless endgame.
  if (moved.role === 'king' && !isCastle && i.phase === 'endgame' && after.board.queen.isEmpty() && centreDistance(move.to) < centreDistance(move.from)) {
    add({ kind: 'king-active', piece: ref(after, move.to), polarity: 'good' });
  }

  return out;
}
