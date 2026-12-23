import { attacks, kingAttacks } from 'chessops/attacks';
import type { Chess } from 'chessops/chess';
import { SquareSet } from 'chessops/squareSet';
import type { Color as CColor, Role, Square } from 'chessops/types';
import { makeSquare, squareFile, squareRank } from 'chessops/util';
import { PIECE_VALUE, pawnStructure } from '../chess/material';
import { attackersTo } from '../chess/see';
import { minorsAtHome } from '../ideas/ideas';
import type { PieceRef } from '../tactics/motifs';
import { PAWN, positional, type Positional, type Score, type Term } from './sf11';

/**
 * What each side has going for it in a quiet position. Every point is
 * something that can be seen on the board (these squares, this pawn, those
 * pieces); how much it counts comes from Stockfish 11's separate scores for
 * king safety, pawns, activity and so on. A point needs both.
 */
export type PointKind =
  | 'king'
  | 'passed-pawn'
  | 'unprotected'
  | 'room'
  | 'development'
  | 'isolated'
  | 'doubled'
  | 'outpost'
  | 'open-file'
  | 'seventh'
  | 'bishop-pair'
  | 'centre'
  | 'king-active';

export interface Point {
  kind: PointKind;
  /** The side it helps. */
  side: CColor;
  /** What it's about: the passed pawn, the isolated pawns, the pieces with nothing protecting them… */
  pieces: PieceRef[];
  /** For a king: the enemy pieces that bear on the squares around it. */
  by?: PieceRef[];
  /** For a king: files beside it (or its own) with none of its pawns in front. */
  files?: string[];
  /** For a king: still in the middle, with castling gone. */
  stranded?: boolean;
  /** Counts for the side it helps and the other: squares to go to, pieces developed. */
  n?: [number, number];
  /** How much it counts, in pawns. */
  weight: number;
}

export interface Points {
  points: Point[];
  /** Everything but material, White's point of view, in pawns. */
  total: number;
  raw: Positional;
}

const other = (c: CColor): CColor => (c === 'white' ? 'black' : 'white');
const W = (c: CColor): 'w' | 'b' => (c === 'white' ? 'w' : 'b');
const rel = (c: CColor, s: Square) => (c === 'white' ? squareRank(s) : 7 - squareRank(s));
const CENTRE = SquareSet.fromSquare(27).with(28).with(35).with(36);
const fromCentre = (s: Square) => Math.max(Math.abs(squareFile(s) - 3.5), Math.abs(squareRank(s) - 3.5));

/** The smallest score, in pawns, worth mentioning. */
const WORTH = 0.2;

export function pointsOf(pos: Chess): Points | undefined {
  const raw = positional(pos);
  if (!raw) return undefined;
  const b = pos.board;
  const mix = (s: Score) => (s[0] * raw.phase + s[1] * (128 - raw.phase)) / 128 / PAWN;
  /** How much better `side` scores than the other on a term. */
  const lead = (t: Term, side: CColor) => mix(raw.terms[t][side]) - mix(raw.terms[t][other(side)]);
  const ref = (s: Square): PieceRef => ({ role: b.getRole(s)!, square: makeSquare(s), color: W(b.getColor(s)!) });
  const points: Point[] = [];
  const middlegame = raw.phase >= 64;
  const queens = b.queen.nonEmpty();

  // Squares a piece can go to: not its own side's, not guarded by an enemy pawn.
  const guarded = (c: CColor) => [...b.pieces(other(c), 'pawn')].reduce((acc, s) => acc.union(attacks(b.get(s)!, s, b.occupied)), SquareSet.empty());
  const freedom = (c: CColor) => {
    const no = guarded(c).union(b[c]);
    return [...b[c].diff(b.pawn).diff(b.king)].map((s) => ({ s, n: attacks(b.get(s)!, s, b.occupied).diff(no).size() }));
  };
  const free = { white: freedom('white'), black: freedom('black') };
  const squares = (c: CColor) => free[c].reduce((n, x) => n + x.n, 0);
  /** Where the pieces stand, without what they're worth. */
  const placement = mix(raw.material) - ['white', 'black'].reduce((n, c) => n + (c === 'white' ? 1 : -1) * worth(b[c as CColor], b, mix), 0);

  for (const side of ['white', 'black'] as const) {
    const them = other(side);
    const put = (kind: PointKind, weight: number, p: Partial<Point> = {}) => {
      if (weight >= WORTH) points.push({ kind, side, pieces: [], weight, ...p });
    };

    // ---- Their king ----
    const k = b.kingOf(them)!;
    if (raw.phase >= 40) {
      const zone = kingAttacks(k).with(k);
      const by = [...b[side].diff(b.pawn).diff(b.king)].filter((s) => attacks(b.get(s)!, s, b.occupied).intersects(zone)).map(ref);
      const pawns = b.pieces(them, 'pawn');
      const files = [-1, 0, 1]
        .map((d) => squareFile(k) + d)
        .filter((f) => f >= 0 && f < 8 && ![...pawns].some((s) => squareFile(s) === f && rel(them, s) > rel(them, k)))
        .map((f) => 'abcdefgh'[f]!);
      const centre = squareFile(k) === 3 || squareFile(k) === 4;
      const stranded = queens && middlegame && centre && !pos.castles.castlingRights.intersects(SquareSet.backrank(them));
      const heavy = b.pieces(side, 'queen').nonEmpty();
      const open = heavy && files.length >= (centre ? 2 : 1) ? files : [];
      if ((by.length >= 2 && heavy) || stranded || (open.length && by.length)) {
        put('king', lead('king', side), { pieces: [ref(k)], ...(by.length >= 2 || open.length ? { by } : {}), ...(open.length ? { files: open } : {}), ...(stranded ? { stranded } : {}) });
      }
    }

    // ---- Passed pawns ----
    const passed = pawnStructure(b, side).passed.filter((s) => ![...b.pieces(side, 'pawn')].some((p) => squareFile(p) === squareFile(s) && rel(side, p) > rel(side, s)));
    const best = passed.sort((x, y) => rel(side, y) - rel(side, x))[0];
    if (best !== undefined && rel(side, best) >= 3) put('passed-pawn', lead('passed', side), { pieces: [ref(best)] });

    // ---- Pieces nothing protects ----
    const loose = [...b[them].diff(b.pawn).diff(b.king)].filter((s) => attackersTo(b, s, them).isEmpty() && attackersTo(b, s, side).nonEmpty());
    if (loose.length) put('unprotected', lead('threats', side), { pieces: loose.map(ref) });

    // ---- Room to move, and pieces still at home ----
    const [mine, theirs] = [squares(side), squares(them)];
    const idle = [minorsAtHome(pos, side), minorsAtHome(pos, them)];
    const ahead = middlegame && idle[1]! - idle[0]! >= 2;
    if (ahead) put('development', lead('mobility', side) + Math.max(0, side === 'white' ? placement : -placement), { n: [4 - idle[0]!, 4 - idle[1]!] });
    if (mine >= theirs * 1.25 && mine - theirs >= 5 && !(middlegame && idle[0]! >= 3 && idle[1]! >= 3)) {
      // A bishop that hasn't moved yet isn't stuck, only waiting.
      const stuck = free[them].filter((x) => x.n === 0 && ['knight', 'bishop'].includes(b.getRole(x.s)!) && rel(them, x.s) > 0);
      put('room', lead('mobility', side) * (ahead ? 0.5 : 1), { n: [mine, theirs], pieces: stuck.slice(0, 1).map((x) => ref(x.s)) });
    }

    // ---- Pawns ----
    const [ps, pt] = [pawnStructure(b, side), pawnStructure(b, them)];
    if (pt.isolated.length > ps.isolated.length) put('isolated', lead('pawns', side), { pieces: pt.isolated.map(ref) });
    else if (pt.doubled.length > ps.doubled.length) put('doubled', lead('pawns', side), { pieces: pt.doubled.map(ref) });

    // ---- Pieces on good squares ----
    for (const s of b.pieces(side, 'knight')) {
      const chasers = [...b.pieces(them, 'pawn')].some((p) => Math.abs(squareFile(p) - squareFile(s)) === 1 && rel(side, p) > rel(side, s));
      const held = b.pieces(side, 'pawn').intersects(attackersTo(b, s, side));
      if (rel(side, s) >= 4 && rel(side, s) <= 5 && !chasers && held) {
        put('outpost', lead('knights', side), { pieces: [ref(s)] });
        break;
      }
    }
    if (b.pieces(them, 'rook').nonEmpty() || queens) {
      const openRook = (c: CColor) => [...b.pieces(c, 'rook')].filter((s) => b.pawn.intersect(SquareSet.fromFile(squareFile(s))).isEmpty());
      const [mineOpen, theirOpen] = [openRook(side), openRook(them)];
      // "To itself": no enemy rook or queen on that file either.
      const alone = mineOpen.find((s) => !b[them].intersect(b.rook.union(b.queen)).intersects(SquareSet.fromFile(squareFile(s))));
      if (alone !== undefined && !theirOpen.length) put('open-file', lead('rooks', side), { pieces: [ref(alone)] });
    }
    const seventh = [...b.pieces(side, 'rook')].filter((s) => rel(side, s) === 6);
    if (seventh.length && (rel(them, k) === 0 || b.pieces(them, 'pawn').intersects(SquareSet.fromRank(side === 'white' ? 6 : 1)))) {
      put('seventh', lead('rooks', side) + Math.max(0, lead('threats', side)), { pieces: seventh.map(ref) });
    }
    if (b.pieces(side, 'bishop').size() === 2 && b.pieces(them, 'bishop').size() < 2 && b.pieces(side, 'bishop').intersect(SquareSet.darkSquares()).size() === 1) {
      put('bishop-pair', 1438 / 16 / PAWN, { pieces: [...b.pieces(side, 'bishop')].map(ref) });
    }

    // ---- The middle ----
    const inCentre = (c: CColor) => b.pieces(c, 'pawn').intersect(CENTRE);
    if (middlegame && inCentre(side).size() > inCentre(them).size()) {
      put('centre', lead('space', side) + 0.5 * Math.max(0, side === 'white' ? placement : -placement), { pieces: [...inCentre(side)].map(ref), n: [inCentre(side).size(), inCentre(them).size()] });
    }
    if (b.queen.isEmpty() && raw.phase <= 40) {
      const near = fromCentre(k) - fromCentre(b.kingOf(side)!);
      if (near >= 1) put('king-active', side === 'white' ? placement : -placement, { pieces: [ref(b.kingOf(side)!)] });
    }
  }
  const total =
    (Object.keys(raw.terms) as Term[]).reduce((n, t) => n + lead(t, 'white'), 0) + placement + mix(raw.imbalance);
  points.sort((x, y) => y.weight - x.weight);
  return { points, total, raw };
}

const VALUE: Record<Role, Score> = { pawn: [128, 213], knight: [781, 854], bishop: [825, 915], rook: [1276, 1380], queen: [2538, 2682], king: [0, 0] };
function worth(set: SquareSet, b: Chess['board'], mix: (s: Score) => number): number {
  let n = 0;
  for (const s of set) n += mix(VALUE[b.getRole(s)!]);
  return n;
}

export type Extra = { role: Role; n: number };
/** What each side has that the other doesn't: a knight for two pawns is [knight ×1] and [pawn ×2]. */
export function materialGap(b: Chess['board']): Record<CColor, Extra[]> {
  const out: Record<CColor, Extra[]> = { white: [], black: [] };
  for (const role of ['queen', 'rook', 'bishop', 'knight', 'pawn'] as const) {
    const d = b.pieces('white', role).size() - b.pieces('black', role).size();
    if (d) out[d > 0 ? 'white' : 'black'].push({ role, n: Math.abs(d) });
  }
  return out;
}
export const points = (xs: readonly Extra[]) => xs.reduce((n, x) => n + PIECE_VALUE[x.role] * x.n, 0);
