import type { Chess } from 'chessops/chess';
import { attacks } from 'chessops/attacks';
import { SquareSet } from 'chessops/squareSet';
import type { Color as CColor, Role, Square } from 'chessops/types';
import { makeSquare } from 'chessops/util';
import type { Color } from '../types';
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
  | 'king-active'
  // What a quieter move does. Each is a plain fact about the board after it.
  | 'takes-back'
  | 'takes'
  | 'escapes-check'
  | 'checks'
  | 'pins'
  | 'guards-pawn'
  | 'seventh-rank'
  | 'open-file'
  | 'outpost'
  | 'blockades'
  | 'offers-trade'
  | 'opens-line'
  | 'clears-castling'
  | 'backs-up'
  | 'gains-space'
  | 'luft'
  | 'more-squares'
  | 'all-protected';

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
  /** For a rook on a file: no pawns at all on it, or only the opponent's. */
  half?: boolean;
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
  /** The opponent's previous move, when there was one. */
  prev?: { uci: string; isCapture: boolean };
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

export function isPassed(pos: Chess, sq: Square, color: CColor): boolean {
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

  quietIdeas(i, before, after, move, toSq, add);
  return out;
}


const isSlider = (r: Role) => r === 'bishop' || r === 'rook' || r === 'queen';
const reach = (pos: Chess, sq: Square) => {
  const p = pos.board.get(sq);
  return p ? attacks(p, sq, pos.board.occupied).diff(pos.board[p.color]) : SquareSet.empty();
};
const pawnsOnFile = (pos: Chess, file: number, c: CColor) => pos.board.pieces(c, 'pawn').intersect(SquareSet.fromFile(file));

/** A square no enemy pawn can ever attack. */
function safeFromPawns(pos: Chess, sq: Square, me: CColor): boolean {
  for (const e of pos.board.pieces(opp(me), 'pawn')) {
    if (Math.abs(fileOfSq(e) - fileOfSq(sq)) !== 1) continue;
    if (me === 'white' ? rankOf(e) > rankOf(sq) : rankOf(e) < rankOf(sq)) return false;
  }
  return true;
}

/** The first own or enemy piece behind `through` on the line from `from`. */
function behind(pos: Chess, from: Square, through: Square): Square | undefined {
  const [df, dr] = [Math.sign(fileOfSq(through) - fileOfSq(from)), Math.sign(rankOf(through) - rankOf(from))];
  for (let f = fileOfSq(through) + df, r = rankOf(through) + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) {
    const sq = r * 8 + f;
    if (pos.board.occupied.has(sq)) return sq;
  }
  return undefined;
}

/** What a move does when nothing louder is going on. All of it can be checked by looking at the board. */
function quietIdeas(i: IdeaInput, before: Chess, after: Chess, move: { from: Square; to: Square }, toSq: Square, add: (idea: Idea) => void): void {
  const me = before.turn;
  const them = opp(me);
  const moved = before.board.get(move.from)!;
  const isCastle = i.san.startsWith('O-O');
  const captured = before.board.get(move.to);
  const piece = ref(after, toSq);
  const up = me === 'white' ? 1 : -1;
  const relRank = (sq: Square) => (me === 'white' ? rankOf(sq) : 7 - rankOf(sq));
  const good = (kind: IdeaKind, extra: Partial<Idea> = {}) => add({ kind, piece, polarity: 'good', ...extra });

  const traded = i.replyUci?.slice(2, 4) === makeSquare(move.to) && !!captured && captured.role !== 'pawn' && moved.role !== 'king' && PIECE_VALUE[captured.role] === PIECE_VALUE[moved.role];
  if (captured && captured.color === them && !isCastle && !traded) {
    const target = { role: captured.role, square: makeSquare(move.to) };
    good(i.prev?.isCapture && i.prev.uci.slice(2, 4) === target.square ? 'takes-back' : 'takes', { target });
  }
  if (before.isCheck()) good('escapes-check');
  if (after.isCheck()) good('checks');
  if (isCastle) return;

  if (isSlider(moved.role)) {
    for (const t of reach(after, toSq).intersect(after.board[them])) {
      const role = after.board.getRole(t)!;
      const back = role === 'pawn' || role === 'king' ? undefined : behind(after, toSq, t);
      if (back !== undefined && after.board.getRole(back) === 'king' && after.board.getColor(back) === them) good('pins', { target: ref(after, t) });
    }
  }

  // A pawn that could be taken for nothing, and now can't.
  for (const sq of before.board.pieces(me, 'pawn')) {
    if (see(before.board, sq, them) < 1) continue;
    if (sq === move.from) {
      if (!captured && after.board.getRole(move.to) === 'pawn' && see(after.board, move.to, them) < 1) good('retreats');
    } else if (after.board.get(sq)?.color === me && see(after.board, sq, them) < 1) {
      good('guards-pawn', { target: ref(after, sq) });
      break;
    }
  }

  if (moved.role === 'rook') {
    if (relRank(toSq) === 6 && relRank(move.from) !== 6) good('seventh-rank');
    if (fileOfSq(move.from) !== fileOfSq(toSq) && pawnsOnFile(after, fileOfSq(toSq), me).isEmpty()) good('open-file', { half: pawnsOnFile(after, fileOfSq(toSq), them).nonEmpty() });
  }
  if (moved.role === 'knight' && relRank(toSq) >= 3 && relRank(toSq) <= 5 && safeFromPawns(after, toSq, me)) {
    const guards = after.board.pieces(me, 'pawn').intersect(attacks({ role: 'pawn', color: them }, toSq, after.board.occupied));
    if (guards.nonEmpty()) good('outpost');
  }
  const front = toSq + 8 * up;
  if (moved.role !== 'pawn' && front >= 0 && front < 64) {
    const p = after.board.get(front);
    if (p && p.role === 'pawn' && p.color === them && isPassed(after, front, them) && i.phase !== 'opening') good('blockades', { target: ref(after, front) });
  }
  if (moved.role !== 'pawn' && moved.role !== 'king' && !captured) {
    const same = reach(after, toSq).intersect(after.board.pieces(them, moved.role)).first();
    // Either side can take, and neither loses by it.
    if (same !== undefined && reach(after, same).has(toSq) && see(after.board, toSq, them) <= 0) good('offers-trade', { target: ref(after, same) });
  }

  // A line opened for a bishop, rook or queen that had none.
  for (const sq of after.board[me].intersect(after.board.bishop)) {
    if (sq === toSq || !HOME_MINORS[me].some(([h]) => h === sq)) continue;
    if (reach(before, sq).isEmpty() && reach(after, sq).nonEmpty()) good('opens-line', { target: ref(after, sq) });
  }
  for (const wing of ['king', 'queen'] as const) {
    const back = me === 'white' ? 0 : 56;
    const rook = back + (wing === 'king' ? 7 : 0);
    if (!before.castles.castlingRights.has(rook) || before.isCheck()) continue;
    const gap = (wing === 'king' ? [5, 6] : [1, 2, 3]).map((f) => back + f);
    if (gap.includes(move.from) && gap.every((g) => !after.board.occupied.has(g)) && moved.role !== 'king') good('clears-castling', { wing });
  }

  const centre = [27, 28, 35, 36];
  for (const c of centre) {
    if (c === toSq || after.board.getColor(c) !== me || after.board.getRole(c) !== 'pawn') continue;
    if (reachOwn(after, toSq).has(c) && !reachOwn(before, move.from).has(c)) {
      good('backs-up', { target: ref(after, c) });
      break;
    }
  }
  if (moved.role === 'pawn') {
    if (relRank(toSq) === 4 && i.phase !== 'endgame' && !captured) good('gains-space');
    const king = after.board.kingOf(me);
    if (king !== undefined && relRank(king) === 0 && (fileOfSq(king) >= 5 || fileOfSq(king) <= 2) && Math.abs(fileOfSq(king) - fileOfSq(move.from)) <= 1 && relRank(move.from) === 1) {
      const flight = (pos: Chess) => attacks({ role: 'king', color: me }, king, pos.board.occupied).diff(pos.board[me]).intersect(SquareSet.fromRank(me === 'white' ? 1 : 6));
      if (flight(before).isEmpty() && flight(after).nonEmpty()) good('luft');
    }
  }
  if (moved.role !== 'pawn' && moved.role !== 'king' && reach(after, toSq).size() >= reach(before, move.from).size() + 3) good('more-squares');

  if (![...after.board[me].diff(after.board.king)].some((sq) => see(after.board, sq, them) > 0)) add({ kind: 'all-protected', piece, polarity: 'neutral' });
}

/** Squares a piece covers, its own side's pieces included. */
function reachOwn(pos: Chess, sq: Square): SquareSet {
  const p = pos.board.get(sq);
  return p ? attacks(p, sq, pos.board.occupied) : SquareSet.empty();
}
