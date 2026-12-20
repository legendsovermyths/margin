import type { Position as Chess } from 'chessops/chess';
import type { Board } from 'chessops/board';
import type { Role, Color as CColor } from 'chessops/types';
import { squareFile, squareRank } from 'chessops/util';

export const PIECE_VALUE: Record<Role, number> = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 0 };
export const ROLES_BY_VALUE: Role[] = ['queen', 'rook', 'bishop', 'knight', 'pawn'];

export interface MaterialSide {
  pawn: number;
  knight: number;
  bishop: number;
  rook: number;
  queen: number;
  points: number;
}

export interface MaterialSnapshot {
  white: MaterialSide;
  black: MaterialSide;
  /** White points minus black points. */
  balance: number;
  pieceCount: number;
}

function side(board: Board, color: CColor): MaterialSide {
  const s: MaterialSide = {
    pawn: board.pieces(color, 'pawn').size(),
    knight: board.pieces(color, 'knight').size(),
    bishop: board.pieces(color, 'bishop').size(),
    rook: board.pieces(color, 'rook').size(),
    queen: board.pieces(color, 'queen').size(),
    points: 0,
  };
  s.points = s.pawn + 3 * s.knight + 3 * s.bishop + 5 * s.rook + 9 * s.queen;
  return s;
}

export function materialOf(board: Board): MaterialSnapshot {
  const white = side(board, 'white');
  const black = side(board, 'black');
  return { white, black, balance: white.points - black.points, pieceCount: board.occupied.size() };
}

/** Material from `color`'s perspective (own points − opponent points). */
export function materialFor(pos: Chess, color: CColor): number {
  const m = materialOf(pos.board);
  return color === 'white' ? m.balance : -m.balance;
}

export type ImbalanceFlag =
  | 'bishop-pair'
  | 'exchange-up'
  | 'minor-for-pawns'
  | 'queen-for-pieces'
  | 'opposite-bishops';

export function imbalances(m: MaterialSnapshot, board: Board): { white: ImbalanceFlag[]; black: ImbalanceFlag[]; shared: ImbalanceFlag[] } {
  const res = { white: [] as ImbalanceFlag[], black: [] as ImbalanceFlag[], shared: [] as ImbalanceFlag[] };
  const sides: ['white' | 'black', MaterialSide, MaterialSide][] = [
    ['white', m.white, m.black],
    ['black', m.black, m.white],
  ];
  for (const [name, me, them] of sides) {
    if (me.bishop >= 2 && them.bishop < 2) res[name].push('bishop-pair');
    const myMinors = me.knight + me.bishop;
    const theirMinors = them.knight + them.bishop;
    if (me.rook - them.rook === 1 && theirMinors - myMinors === 1) res[name].push('exchange-up');
    if (myMinors - theirMinors >= 1 && them.pawn - me.pawn >= 2 && me.rook === them.rook && me.queen === them.queen)
      res[name].push('minor-for-pawns');
    if (me.queen - them.queen === -1 && myMinors + 2 * me.rook - theirMinors - 2 * them.rook >= 2)
      res[name].push('queen-for-pieces');
  }
  if (m.white.bishop === 1 && m.black.bishop === 1 && m.white.knight + m.white.rook + m.white.queen === 0 && m.black.knight + m.black.rook + m.black.queen === 0) {
    const wb = board.pieces('white', 'bishop').first();
    const bb = board.pieces('black', 'bishop').first();
    if (wb !== undefined && bb !== undefined) {
      const colourOf = (sq: number) => (squareFile(sq) + squareRank(sq)) % 2;
      if (colourOf(wb) !== colourOf(bb)) res.shared.push('opposite-bishops');
    }
  }
  return res;
}

export interface PawnStructure {
  isolated: number[];
  doubled: number[];
  passed: number[];
}

/** Pawn structure for one side: square indices of isolated, doubled and passed pawns. */
export function pawnStructure(board: Board, color: CColor): PawnStructure {
  const mine = board.pieces(color, 'pawn');
  const theirs = board.pieces(color === 'white' ? 'black' : 'white', 'pawn');
  const files = new Array<number>(8).fill(0);
  for (const sq of mine) files[squareFile(sq)]! += 1;
  const res: PawnStructure = { isolated: [], doubled: [], passed: [] };
  for (const sq of mine) {
    const f = squareFile(sq);
    const r = squareRank(sq);
    if ((f === 0 || files[f - 1] === 0) && (f === 7 || files[f + 1] === 0)) res.isolated.push(sq);
    if ((files[f] ?? 0) > 1) res.doubled.push(sq);
    let blocked = false;
    for (const t of theirs) {
      const tf = squareFile(t);
      const tr = squareRank(t);
      if (Math.abs(tf - f) <= 1 && (color === 'white' ? tr > r : tr < r)) {
        blocked = true;
        break;
      }
    }
    if (!blocked) res.passed.push(sq);
  }
  return res;
}
