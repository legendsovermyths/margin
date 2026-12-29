import type { Position } from 'chessops/chess';
import { attacks, kingAttacks } from 'chessops/attacks';
import type { Color as CColor, Role, Square } from 'chessops/types';
import { squareFile, squareRank } from 'chessops/util';
import { attackersTo } from '../chess/see';

/** Checkmates with a name, read off the final position. */
export type MatePattern =
  | 'smothered'
  | 'back-rank'
  | 'anastasia'
  | 'arabian'
  | 'hook'
  | 'opera'
  | 'epaulette';

export const MATE_NAME: Record<MatePattern, string> = {
  smothered: 'smothered mate',
  'back-rank': 'back-rank mate',
  anastasia: "Anastasia's mate",
  arabian: 'Arabian mate',
  hook: 'hook mate',
  opera: 'opera mate',
  epaulette: 'epaulette mate',
};

const other = (c: CColor): CColor => (c === 'white' ? 'black' : 'white');
const df = (a: Square, b: Square) => Math.abs(squareFile(a) - squareFile(b));
const dr = (a: Square, b: Square) => Math.abs(squareRank(a) - squareRank(b));
const dist = (a: Square, b: Square) => Math.max(df(a, b), dr(a, b));
const at = (f: number, r: number): Square | undefined => (f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : undefined);

/** The name of the checkmate on the board, if it has one. */
export function matePattern(pos: Position): MatePattern | undefined {
  if (!pos.isCheckmate()) return undefined;
  const b = pos.board;
  const them = pos.turn;
  const me = other(them);
  const k = b.kingOf(them);
  if (k === undefined) return undefined;
  const checkers = attackersTo(b, k, me);
  const c = checkers.singleSquare();
  if (c === undefined) return undefined;
  const role = b.getRole(c)!;
  const around = kingAttacks(k);
  const own = around.intersect(b[them]);
  const mine = (r: Role) => b.pieces(me, r);
  const [kf, kr] = [squareFile(k), squareRank(k)];
  const back = them === 'white' ? 0 : 7;
  const up = them === 'white' ? 1 : -1;
  const edge = kf === 0 || kf === 7 || kr === 0 || kr === 7;
  const corner = (kf === 0 || kf === 7) && (kr === 0 || kr === 7);
  const adjacent = dist(c, k) === 1;
  const straight = df(c, k) === 0 || dr(c, k) === 0;

  if (role === 'knight') {
    return own.size() === around.size() ? 'smothered' : undefined;
  }

  if (role === 'rook' || role === 'queen') {
    const inFront = [-1, 0, 1].map((d) => at(kf + d, kr + up)).filter((s): s is Square => s !== undefined);
    if (kr === back && dr(c, k) === 0 && inFront.every((s) => own.has(s))) return 'back-rank';
  }

  if (role === 'rook') {
    const knights = mine('knight');
    if (corner && adjacent && straight) {
      const n = [...knights].find((s) => df(s, k) === 2 && dr(s, k) === 2);
      if (n !== undefined && attacks(b.get(n)!, n, b.occupied).has(c)) return 'arabian';
    }
    // The king is held against the edge by its own piece and a knight.
    if ((kf === 0 || kf === 7) && df(c, k) === 0) {
      const inner = at(kf === 0 ? 1 : 6, kr);
      if (inner !== undefined && own.has(inner) && [...knights].some((s) => squareRank(s) === kr && df(s, k) === 3)) return 'anastasia';
    }
    if (adjacent && straight) {
      const by = attackersTo(b, c, me);
      const n = [...knights].find((s) => by.has(s));
      if (n !== undefined && dist(n, k) === 1 && attackersTo(b, n, me).intersect(mine('pawn')).nonEmpty() && own.intersect(b.pawn).nonEmpty()) return 'hook';
      if (by.intersect(mine('bishop')).nonEmpty() && kr === back && dr(c, k) === 0 && own.intersect(b.pawn).nonEmpty()) return 'opera';
    }
    return undefined;
  }

  if (role === 'queen') {
    if (straight && dist(c, k) === 2 && edge) {
      const sides = df(c, k) === 0 ? [at(kf - 1, kr), at(kf + 1, kr)] : [at(kf, kr - 1), at(kf, kr + 1)];
      if (sides.every((s) => s !== undefined && own.has(s))) return 'epaulette';
    }
  }
  return undefined;
}
