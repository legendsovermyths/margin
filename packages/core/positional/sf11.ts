/*
 * The hand-written evaluation of Stockfish 11 (January 2020), the last version
 * to score king safety, pawns, activity and so on separately. Ported to
 * TypeScript from src/evaluate.cpp, pawns.cpp, material.cpp and psqt.cpp.
 *
 * Copyright (C) 2004-2020 the Stockfish developers (see AUTHORS there).
 * GPL-3.0-or-later, like Margin.
 *
 * Only the terms are ported, not the final scaling: Margin never uses this to
 * say who is better, only to say why, when today's Stockfish agrees.
 * bench/positional.ts compares every term with the original program.
 */
import type { Chess } from 'chessops/chess';
import { between, bishopAttacks, kingAttacks, knightAttacks, pawnAttacks, queenAttacks, ray, rookAttacks } from 'chessops/attacks';
import { SquareSet } from 'chessops/squareSet';
import type { Color, Role, Square } from 'chessops/types';

/** A middlegame and an endgame value, in Stockfish's units (PAWN is one pawn). */
export type Score = readonly [mg: number, eg: number];
export const PAWN = 213;

export type Term = 'pawns' | 'knights' | 'bishops' | 'rooks' | 'queens' | 'mobility' | 'king' | 'threats' | 'passed' | 'space';
export const TERMS: readonly Term[] = ['pawns', 'knights', 'bishops', 'rooks', 'queens', 'mobility', 'king', 'threats', 'passed', 'space'];

export interface Positional {
  terms: Record<Term, Record<Color, Score>>;
  /** Pieces and where they stand, White minus Black. */
  material: Score;
  imbalance: Score;
  initiative: Score;
  /** How much of a middlegame this is: 128 all of it, 0 none. */
  phase: number;
}

type BB = SquareSet;
const COLORS: readonly Color[] = ['white', 'black'];
const other = (c: Color): Color => (c === 'white' ? 'black' : 'white');
const file = (s: Square) => s & 7;
const rank = (s: Square) => s >> 3;
const relRank = (c: Color, s: Square) => (c === 'white' ? rank(s) : 7 - rank(s));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const queenside = (f: number) => Math.min(f, 7 - f);
const distance = (a: Square, b: Square) => Math.max(Math.abs(file(a) - file(b)), Math.abs(rank(a) - rank(b)));
const div = (a: number, b: number) => Math.trunc(a / b);

const add = (a: Score, b: Score, k = 1): Score => [a[0] + b[0] * k, a[1] + b[1] * k];
const ZERO: Score = [0, 0];

const F = [0, 1, 2, 3, 4, 5, 6, 7].map((f) => SquareSet.fromFile(f));
const R = [0, 1, 2, 3, 4, 5, 6, 7].map((r) => SquareSet.fromRank(r));
const union = (...xs: BB[]) => xs.reduce((a, b) => a.union(b), SquareSet.empty());
const QUEENSIDE = union(F[0]!, F[1]!, F[2]!, F[3]!);
const KINGSIDE = union(F[4]!, F[5]!, F[6]!, F[7]!);
const CENTER_FILES = union(F[2]!, F[3]!, F[4]!, F[5]!);
const CENTER = union(F[3]!, F[4]!).intersect(union(R[3]!, R[4]!));
const KING_FLANK = [QUEENSIDE.diff(F[3]!), QUEENSIDE, QUEENSIDE, CENTER_FILES, CENTER_FILES, KINGSIDE, KINGSIDE, KINGSIDE.diff(F[4]!)];
const DARK = SquareSet.darkSquares();

const up = (c: Color) => (c === 'white' ? 8 : -8);
const shiftUp = (c: Color, b: BB) => (c === 'white' ? b.shl64(8) : b.shr64(8));
const shiftDown = (c: Color, b: BB) => shiftUp(other(c), b);
const adjacentFiles = (f: number) => union(...(f > 0 ? [F[f - 1]!] : []), ...(f < 7 ? [F[f + 1]!] : []));
function forwardRanks(c: Color, s: Square): BB {
  let out = SquareSet.empty();
  if (c === 'white') for (let r = rank(s) + 1; r < 8; r++) out = out.union(R[r]!);
  else for (let r = rank(s) - 1; r >= 0; r--) out = out.union(R[r]!);
  return out;
}
const forwardFile = (c: Color, s: Square) => forwardRanks(c, s).intersect(F[file(s)]!);
const attackSpan = (c: Color, s: Square) => forwardRanks(c, s).intersect(adjacentFiles(file(s)));
const passedSpan = (c: Color, s: Square) => forwardRanks(c, s).intersect(adjacentFiles(file(s)).union(F[file(s)]!));

function pawnAttacksOf(c: Color, pawns: BB): { once: BB; twice: BB } {
  let once = SquareSet.empty();
  let twice = SquareSet.empty();
  for (const s of pawns) {
    const a = pawnAttacks(c, s);
    twice = twice.union(once.intersect(a));
    once = once.union(a);
  }
  return { once, twice };
}

const MG: Record<Role, number> = { pawn: 128, knight: 781, bishop: 825, rook: 1276, queen: 2538, king: 0 };
const EG: Record<Role, number> = { pawn: 213, knight: 854, bishop: 915, rook: 1380, queen: 2682, king: 0 };

// ---- Tables, as in the original ----

const PSQ: Record<Exclude<Role, 'pawn'>, readonly (readonly number[])[]> = {
  knight: [
    [-175, -96, -92, -65, -74, -49, -73, -21], [-77, -67, -41, -54, -27, -18, -15, 8], [-61, -40, -17, -27, 6, -8, 12, 29], [-35, -35, 8, -2, 40, 13, 49, 28],
    [-34, -45, 13, -16, 44, 9, 51, 39], [-9, -51, 22, -44, 58, -16, 53, 17], [-67, -69, -27, -50, 4, -51, 37, 12], [-201, -100, -83, -88, -56, -56, -26, -17],
  ],
  bishop: [
    [-53, -57, -5, -30, -8, -37, -23, -12], [-15, -37, 8, -13, 19, -17, 4, 1], [-7, -16, 21, -1, -5, -2, 17, 10], [-5, -20, 11, -6, 25, 0, 39, 17],
    [-12, -17, 29, -1, 22, -14, 31, 15], [-16, -30, 6, 6, 1, 4, 11, 6], [-17, -31, -14, -20, 5, -1, 0, 1], [-48, -46, 1, -42, -14, -37, -23, -24],
  ],
  rook: [
    [-31, -9, -20, -13, -14, -10, -5, -9], [-21, -12, -13, -9, -8, -1, 6, -2], [-25, 6, -11, -8, -1, -2, 3, -6], [-13, -6, -5, 1, -4, -9, -6, 7],
    [-27, -5, -15, 8, -4, 7, 3, -6], [-22, 6, -2, 1, 6, -7, 12, 10], [-2, 4, 12, 5, 16, 20, 18, -5], [-17, 18, -19, 0, -1, 19, 9, 13],
  ],
  queen: [
    [3, -69, -5, -57, -5, -47, 4, -26], [-3, -55, 5, -31, 8, -22, 12, -4], [-3, -39, 6, -18, 13, -9, 7, 3], [4, -23, 5, -3, 9, 13, 8, 24],
    [0, -29, 14, -6, 12, 9, 5, 21], [-4, -38, 10, -18, 6, -12, 8, 1], [-5, -50, 6, -27, 10, -24, 8, -8], [-2, -75, -2, -52, 1, -43, -2, -36],
  ],
  king: [
    [271, 1, 327, 45, 271, 85, 198, 76], [278, 53, 303, 100, 234, 133, 179, 135], [195, 88, 258, 130, 169, 169, 120, 175], [164, 103, 190, 156, 138, 172, 98, 172],
    [154, 96, 179, 166, 105, 199, 70, 199], [123, 92, 145, 172, 81, 184, 31, 191], [88, 47, 120, 121, 65, 116, 33, 131], [59, 11, 89, 59, 45, 73, -1, 78],
  ],
};
const PSQ_PAWN: readonly (readonly number[])[] = [
  [],
  [3, -10, 3, -6, 10, 10, 19, 0, 16, 14, 19, 7, 7, -5, -5, -19],
  [-9, -10, -15, -10, 11, -10, 15, 4, 32, 4, 22, 3, 5, -6, -22, -4],
  [-8, 6, -23, -2, 6, -8, 20, -4, 40, -13, 17, -12, 4, -10, -12, -9],
  [13, 9, 0, 4, -13, 3, 1, -12, 11, -12, -2, -6, -13, 13, 5, 8],
  [-5, 28, -12, 20, -7, 21, 22, 28, -8, 30, -5, 7, -15, 6, -18, 13],
  [-7, 0, 7, -11, -3, 12, -13, 21, 5, 25, -16, 19, 10, 4, -8, 7],
];
const pair = (t: readonly number[], i: number): Score => [t[2 * i]!, t[2 * i + 1]!];

const CONNECTED = [0, 7, 8, 12, 29, 48, 86];
const SHELTER = [
  [-6, 81, 93, 58, 39, 18, 25, 0],
  [-43, 61, 35, -49, -29, -11, -63, 0],
  [-10, 75, 23, -2, 32, 3, -45, 0],
  [-39, -13, -29, -52, -48, -67, -166, 0],
];
const STORM = [
  [85, -289, -166, 97, 50, 45, 50, 0],
  [46, -25, 122, 45, 37, -10, 20, 0],
  [-6, 51, 168, 34, -2, -22, -14, 0],
  [-15, -11, 101, 4, 11, -15, -29, 0],
];
const MOBILITY: Record<'knight' | 'bishop' | 'rook' | 'queen', readonly number[]> = {
  knight: [-62, -81, -53, -56, -12, -30, -4, -14, 3, 8, 13, 15, 22, 23, 28, 27, 33, 33],
  bishop: [-48, -59, -20, -23, 16, -3, 26, 13, 38, 24, 51, 42, 55, 54, 63, 57, 63, 65, 68, 73, 81, 78, 81, 86, 91, 88, 98, 97],
  rook: [-58, -76, -27, -18, -15, 28, -10, 55, -5, 69, -2, 82, 9, 112, 16, 118, 30, 132, 29, 142, 32, 155, 38, 165, 46, 166, 48, 169, 58, 171],
  queen: [
    -39, -36, -21, -15, 3, 8, 3, 18, 14, 34, 22, 54, 28, 61, 41, 73, 43, 79, 48, 92, 56, 94, 60, 104, 60, 113, 66, 120, 67, 123, 70, 126, 71, 133, 73, 136, 79, 140, 88, 143, 88, 148, 99, 166, 102,
    170, 102, 175, 106, 184, 109, 191, 113, 206, 116, 212,
  ],
};
const KING_ATTACK_WEIGHT = { knight: 81, bishop: 52, rook: 44, queen: 10 };
const BY_MINOR: Record<Role, Score> = { pawn: [6, 32], knight: [59, 41], bishop: [79, 56], rook: [90, 119], queen: [79, 161], king: ZERO };
const BY_ROOK: Record<Role, Score> = { pawn: [3, 44], knight: [38, 71], bishop: [38, 61], rook: [0, 38], queen: [51, 38], king: ZERO };
const PASSED_RANK: Score[] = [ZERO, [10, 28], [17, 33], [15, 41], [62, 72], [168, 177], [276, 260], ZERO];
const OURS = [[1438], [40, 38], [32, 255, -62], [0, 104, 4, 0], [-26, -2, 47, 105, -208], [-189, 24, 117, 133, -134, -6]];
const THEIRS = [[0], [36, 0], [9, 63, 0], [59, 65, 42, 0], [46, 39, 24, -24, 0], [97, 100, -42, 137, 268, 0]];

/** Pieces that stand alone between a slider of `sliders` and `target`, whichever side they belong to. */
function blockers(pos: Chess, sliders: BB, target: Square): BB {
  const b = pos.board;
  const snipers = rookAttacks(target, SquareSet.empty())
    .intersect(b.rook.union(b.queen))
    .union(bishopAttacks(target, SquareSet.empty()).intersect(b.bishop.union(b.queen)))
    .intersect(sliders);
  const occupied = b.occupied.diff(snipers);
  let out = SquareSet.empty();
  for (const s of snipers) {
    const between_ = between(target, s).intersect(occupied);
    if (between_.size() === 1) out = out.union(between_);
  }
  return out;
}

type Attacked = Record<Role | 'all', BB>;

/**
 * Every term for a position, or undefined in check and against a lone king,
 * where the original has no terms to give either.
 */
export function positional(pos: Chess): Positional | undefined {
  if (pos.isCheck()) return undefined;
  const b = pos.board;
  const lone = COLORS.some((c) => b[c].size() === 1);
  if (lone) return undefined;
  const kings = { white: b.kingOf('white')!, black: b.kingOf('black')! };
  const occ = b.occupied;
  const pawns = { white: b.pieces('white', 'pawn'), black: b.pieces('black', 'pawn') };
  const count = (c: Color, r: Role) => b.pieces(c, r).size();
  const terms = Object.fromEntries(TERMS.map((t) => [t, { white: ZERO, black: ZERO }])) as unknown as Record<Term, Record<Color, Score>>;
  const put = (t: Term, c: Color, s: Score, k = 1) => (terms[t][c] = add(terms[t][c], s, k));

  // ---- Material and squares ----
  let material: Score = ZERO;
  const npm = { white: 0, black: 0 };
  for (const s of occ) {
    const p = b.get(s)!;
    const rel = p.color === 'white' ? s : s ^ 56;
    const at = p.role === 'pawn' ? pair(PSQ_PAWN[rank(rel)]!, file(s)) : pair(PSQ[p.role][rank(rel)]!, queenside(file(s)));
    material = add(material, [MG[p.role] + at[0], EG[p.role] + at[1]], p.color === 'white' ? 1 : -1);
    if (p.role !== 'pawn') npm[p.color] += MG[p.role];
  }
  const counts = (c: Color) => [count(c, 'bishop') > 1 ? 1 : 0, count(c, 'pawn'), count(c, 'knight'), count(c, 'bishop'), count(c, 'rook'), count(c, 'queen')];
  const imbalanceOf = (us: number[], them: number[]) =>
    us.reduce((sum, n, i) => (n ? sum + n * OURS[i]!.reduce((v, q, j) => v + q * us[j]! + THEIRS[i]![j]! * them[j]!, 0) : sum), 0);
  const imb = div(imbalanceOf(counts('white'), counts('black')) - imbalanceOf(counts('black'), counts('white')), 16);
  const imbalance: Score = [imb, imb];

  // ---- Pawns ----
  const pawnHits = { white: pawnAttacksOf('white', pawns.white), black: pawnAttacksOf('black', pawns.black) };
  const span = { white: pawnHits.white.once, black: pawnHits.black.once };
  const passed = { white: SquareSet.empty(), black: SquareSet.empty() };
  for (const us of COLORS) {
    const them = other(us);
    const [ours, theirs, d] = [pawns[us], pawns[them], up(us)];
    for (const s of ours) {
      const r = relRank(us, s);
      const opposed = theirs.intersect(forwardFile(us, s)).nonEmpty();
      const blocked = theirs.has(s + d) ? SquareSet.fromSquare(s + d) : SquareSet.empty();
      const stoppers = theirs.intersect(passedSpan(us, s));
      const lever = theirs.intersect(pawnAttacks(us, s));
      const leverPush = theirs.intersect(pawnAttacks(us, s + d));
      const doubled = ours.has(s - d);
      const neighbours = ours.intersect(adjacentFiles(file(s)));
      const phalanx = neighbours.intersect(R[rank(s)]!);
      const support = neighbours.intersect(R[rank(s - d)]!);
      const backward = neighbours.intersect(forwardRanks(them, s + d)).isEmpty() && (leverPush.nonEmpty() || blocked.nonEmpty());
      if (!backward && blocked.isEmpty()) span[us] = span[us].union(attackSpan(us, s));
      const isPassed =
        stoppers.xor(lever).isEmpty() ||
        (stoppers.xor(leverPush).isEmpty() && phalanx.size() >= leverPush.size()) ||
        (stoppers.equals(blocked) && r >= 4 && shiftUp(us, support).diff(theirs.union(pawnHits[them].twice)).nonEmpty());
      if (isPassed) passed[us] = passed[us].with(s);

      if (support.nonEmpty() || phalanx.nonEmpty()) {
        const v = CONNECTED[r]! * (2 + (phalanx.nonEmpty() ? 1 : 0) - (opposed ? 1 : 0)) + 21 * support.size();
        put('pawns', us, [v, div(v * (r - 2), 4)]);
      } else if (neighbours.isEmpty()) {
        put('pawns', us, [5, 15], -1);
        if (!opposed) put('pawns', us, [13, 27], -1);
      } else if (backward) {
        put('pawns', us, [9, 24], -1);
        if (!opposed) put('pawns', us, [13, 27], -1);
      }
      if (support.isEmpty()) {
        if (doubled) put('pawns', us, [11, 56], -1);
        if (lever.size() > 1) put('pawns', us, [0, 56], -1);
      }
    }
  }

  // ---- What each side attacks ----
  const kingBlockers = { white: blockers(pos, b.black, kings.white), black: blockers(pos, b.white, kings.black) };
  const attacked = {} as Record<Color, Attacked>;
  const twice = {} as Record<Color, BB>;
  const area = {} as Record<Color, BB>;
  const ring = {} as Record<Color, BB>;
  const attackers = { white: 0, black: 0 };
  const weight = { white: 0, black: 0 };
  const hits = { white: 0, black: 0 };
  for (const us of COLORS) {
    const them = other(us);
    const low = us === 'white' ? R[1]!.union(R[2]!) : R[6]!.union(R[5]!);
    const stuck = pawns[us].intersect(shiftDown(us, occ).union(low));
    area[us] = union(stuck, b.pieces(us, 'king'), b.pieces(us, 'queen'), kingBlockers[us], pawnHits[them].once).complement();
    const k = kingAttacks(kings[us]);
    attacked[us] = { king: k, pawn: pawnHits[us].once, knight: SquareSet.empty(), bishop: SquareSet.empty(), rook: SquareSet.empty(), queen: SquareSet.empty(), all: k.union(pawnHits[us].once) };
    twice[us] = pawnHits[us].twice.union(k.intersect(pawnHits[us].once));
    const c = clamp(rank(kings[us]), 1, 6) * 8 + clamp(file(kings[us]), 1, 6);
    ring[us] = kingAttacks(c).with(c);
    attackers[them] = ring[us].intersect(pawnHits[them].once).size();
    ring[us] = ring[us].diff(pawnHits[us].twice);
  }

  // ---- Pieces ----
  const roles = ['knight', 'bishop', 'rook', 'queen'] as const;
  for (const role of roles) {
    for (const us of COLORS) {
      const them = other(us);
      const term = `${role}s` as Term;
      const outposts = us === 'white' ? union(R[3]!, R[4]!, R[5]!) : union(R[4]!, R[3]!, R[2]!);
      for (const s of b.pieces(us, role)) {
        let a =
          role === 'knight' ? knightAttacks(s)
          : role === 'bishop' ? bishopAttacks(s, occ.xor(b.queen))
          : role === 'rook' ? rookAttacks(s, occ.xor(b.queen).xor(b.pieces(us, 'rook')))
          : queenAttacks(s, occ);
        if (kingBlockers[us].has(s)) a = a.intersect(ray(kings[us], s));
        twice[us] = twice[us].union(attacked[us].all.intersect(a));
        attacked[us][role] = attacked[us][role].union(a);
        attacked[us].all = attacked[us].all.union(a);
        if (a.intersects(ring[them])) {
          attackers[us]++;
          weight[us] += KING_ATTACK_WEIGHT[role];
          hits[us] += a.intersect(attacked[them].king).size();
        }
        const mob = a.intersect(area[us]).size();
        put('mobility', us, pair(MOBILITY[role], mob));

        if (role === 'knight' || role === 'bishop') {
          const posts = outposts.intersect(attacked[us].pawn).diff(span[them]);
          if (posts.has(s)) put(term, us, [30, 21], role === 'knight' ? 2 : 1);
          else if (role === 'knight' && posts.intersect(a).diff(b[us]).nonEmpty()) put(term, us, [32, 10]);
          if (shiftDown(us, b.pawn).has(s)) put(term, us, [18, 3]);
          put(term, us, [7, 8], -distance(s, kings[us]));
          if (role === 'bishop') {
            const same = pawns[us].intersect(DARK.has(s) ? DARK : DARK.complement()).size();
            const blocked = pawns[us].intersect(shiftDown(us, occ)).intersect(CENTER_FILES).size();
            put(term, us, [3, 7], -same * (1 + blocked));
            if (bishopAttacks(s, b.pawn).intersect(CENTER).size() > 1) put(term, us, [45, 0]);
          }
        } else if (role === 'rook') {
          if (F[file(s)]!.intersects(b.queen)) put(term, us, [7, 6]);
          if (pawns[us].intersect(F[file(s)]!).isEmpty()) put(term, us, pawns[them].intersect(F[file(s)]!).isEmpty() ? [47, 25] : [21, 4]);
          else if (mob <= 3) {
            const kf = file(kings[us]);
            const canCastle = pos.castles.castlingRights.intersects(us === 'white' ? R[0]! : R[7]!);
            if (kf < 4 === file(s) < kf) put(term, us, [52, 10], -(1 + (canCastle ? 0 : 1)));
          }
        } else if (blockers(pos, b[them].intersect(b.rook.union(b.bishop)), s).nonEmpty()) put(term, us, [49, 15], -1);
      }
    }
  }

  // ---- Kings ----
  for (const us of COLORS) {
    const them = other(us);
    const ksq = kings[us];
    let score = kingSafety(pos, us, ksq);
    const weak = attacked[them].all.diff(twice[us]).intersect(attacked[us].all.complement().union(attacked[us].king).union(attacked[us].queen));
    const safe = b[them].complement().intersect(attacked[us].all.complement().union(weak.intersect(twice[them])));
    const through = occ.xor(b.pieces(us, 'queen'));
    const [r1, b1] = [rookAttacks(ksq, through), bishopAttacks(ksq, through)];
    let danger = 0;
    let unsafe = SquareSet.empty();
    const rookChecks = r1.intersect(safe).intersect(attacked[them].rook);
    if (rookChecks.nonEmpty()) danger += 1080;
    else unsafe = unsafe.union(r1.intersect(attacked[them].rook));
    const queenChecks = r1.union(b1).intersect(attacked[them].queen).intersect(safe).diff(attacked[us].queen).diff(rookChecks);
    if (queenChecks.nonEmpty()) danger += 780;
    if (b1.intersect(attacked[them].bishop).intersect(safe).diff(queenChecks).nonEmpty()) danger += 635;
    else unsafe = unsafe.union(b1.intersect(attacked[them].bishop));
    const knightChecks = knightAttacks(ksq).intersect(attacked[them].knight);
    if (knightChecks.intersects(safe)) danger += 790;
    else unsafe = unsafe.union(knightChecks);

    const camp = (us === 'white' ? union(R[5]!, R[6]!, R[7]!) : union(R[0]!, R[1]!, R[2]!)).complement();
    const flank = KING_FLANK[file(ksq)]!.intersect(camp);
    const hit = attacked[them].all.intersect(flank);
    const flankAttack = hit.size() + hit.intersect(twice[them]).size();
    const flankDefense = attacked[us].all.intersect(flank).size();
    danger +=
      attackers[them] * weight[them] +
      185 * ring[us].intersect(weak).size() +
      148 * unsafe.size() +
      98 * kingBlockers[us].size() +
      69 * hits[them] +
      div(3 * flankAttack * flankAttack, 8) +
      (terms.mobility[them][0] - terms.mobility[us][0]) -
      (count(them, 'queen') ? 0 : 873) -
      (attacked[us].knight.intersects(attacked[us].king) ? 100 : 0) -
      div(6 * score[0], 8) -
      4 * flankDefense +
      37;
    if (danger > 100) score = add(score, [div(danger * danger, 4096), div(danger, 16)], -1);
    if (b.pawn.intersect(KING_FLANK[file(ksq)]!).isEmpty()) score = add(score, [17, 95], -1);
    score = add(score, [8, 0], -flankAttack);
    put('king', us, score);
  }

  // ---- Threats ----
  for (const us of COLORS) {
    const them = other(us);
    const pieces = b[them].diff(b.pawn);
    const strong = attacked[them].pawn.union(twice[them].diff(twice[us]));
    const defended = pieces.intersect(strong);
    const weak = b[them].diff(strong).intersect(attacked[us].all);
    for (const s of defended.union(weak).intersect(attacked[us].knight.union(attacked[us].bishop))) put('threats', us, BY_MINOR[b.getRole(s)!]);
    for (const s of weak.intersect(attacked[us].rook)) put('threats', us, BY_ROOK[b.getRole(s)!]);
    if (weak.intersects(attacked[us].king)) put('threats', us, [24, 89]);
    put('threats', us, [69, 36], weak.intersect(attacked[them].all.complement().union(pieces.intersect(twice[us]))).size());
    put('threats', us, [7, 7], attacked[them].all.diff(strong).intersect(attacked[us].all).size());
    let safe = attacked[them].all.complement().union(attacked[us].all);
    put('threats', us, [173, 94], pawnAttacksOf(us, pawns[us].intersect(safe)).once.intersect(pieces).size());
    let push = shiftUp(us, pawns[us]).diff(occ);
    push = push.union(shiftUp(us, push.intersect(us === 'white' ? R[2]! : R[5]!)).diff(occ));
    push = push.diff(attacked[them].pawn).intersect(safe);
    put('threats', us, [48, 39], pawnAttacksOf(us, push).once.intersect(pieces).size());
    if (count(them, 'queen') === 1) {
      const q = b.pieces(them, 'queen').first()!;
      safe = area[us].diff(strong);
      put('threats', us, [16, 12], attacked[us].knight.intersect(knightAttacks(q)).intersect(safe).size());
      const sliders = attacked[us].bishop.intersect(bishopAttacks(q, occ)).union(attacked[us].rook.intersect(rookAttacks(q, occ)));
      put('threats', us, [59, 18], sliders.intersect(safe).intersect(twice[us]).size());
    }
  }

  // ---- Passed pawns ----
  for (const us of COLORS) {
    const them = other(us);
    const d = up(us);
    const near = (c: Color, s: Square) => Math.min(distance(kings[c], s), 5);
    for (const s of passed[us]) {
      const r = relRank(us, s);
      let bonus = PASSED_RANK[r]!;
      if (r > 2) {
        const w = 5 * r - 13;
        const block = s + d;
        bonus = add(bonus, [0, (div(near(them, block) * 19, 4) - near(us, block) * 2) * w]);
        if (r !== 6) bonus = add(bonus, [0, near(us, block + d) * w], -1);
        if (!occ.has(block)) {
          const path = forwardFile(us, s);
          let unsafe = passedSpan(us, s);
          const behind = forwardFile(them, s).intersect(b.rook.union(b.queen));
          if (!b[them].intersects(behind)) unsafe = unsafe.intersect(attacked[them].all);
          let k = unsafe.isEmpty() ? 35 : !unsafe.intersects(path) ? 20 : !unsafe.has(block) ? 9 : 0;
          if (b[us].intersects(behind) || attacked[us].all.has(block)) k += 5;
          bonus = add(bonus, [k * w, k * w]);
        }
      }
      if (pawns[them].intersects(passedSpan(us, s + d)) || b.pawn.has(s + d)) bonus = [div(bonus[0], 2), div(bonus[1], 2)];
      put('passed', us, add(bonus, [11, 8], -queenside(file(s))));
    }
  }

  // ---- Space ----
  if (npm.white + npm.black >= 12222) {
    for (const us of COLORS) {
      const them = other(us);
      const mask = CENTER_FILES.intersect(us === 'white' ? union(R[1]!, R[2]!, R[3]!) : union(R[6]!, R[5]!, R[4]!));
      const safe = mask.diff(pawns[us]).diff(attacked[them].pawn);
      let behind = pawns[us];
      behind = behind.union(shiftDown(us, behind));
      behind = behind.union(shiftDown(us, shiftDown(us, behind)));
      const bonus = safe.size() + behind.intersect(safe).diff(attacked[them].all).size();
      const n = b[us].size() - 1;
      put('space', us, [div(bonus * n * n, 16), 0]);
    }
  }

  // ---- Initiative ----
  let total = add(material, imbalance);
  for (const t of TERMS) total = add(add(total, terms[t].white), terms[t].black, -1);
  const [wk, bk] = [kings.white, kings.black];
  const outflanking = Math.abs(file(wk) - file(bk)) - Math.abs(rank(wk) - rank(bk));
  const both = b.pawn.intersects(QUEENSIDE) && b.pawn.intersects(KINGSIDE);
  const passedCount = passed.white.size() + passed.black.size();
  const complexity =
    9 * passedCount +
    11 * b.pawn.size() +
    9 * outflanking +
    (rank(wk) > 3 || rank(bk) < 4 ? 12 : 0) +
    (both ? 21 : 0) +
    (npm.white + npm.black ? 0 : 51) -
    (!passedCount && outflanking < 0 && !both ? 43 : 0) -
    100;
  const initiative: Score = [Math.sign(total[0]) * Math.max(Math.min(complexity + 50, 0), -Math.abs(total[0])), Math.sign(total[1]) * Math.max(complexity, -Math.abs(total[1]))];

  const phase = div((clamp(npm.white + npm.black, 3915, 15258) - 3915) * 128, 15258 - 3915);
  return { terms, material, imbalance, initiative, phase };
}

/** Pawn cover and storm around a king standing on `ksq`. */
function shelter(pos: Chess, us: Color, ksq: Square): Score {
  const them = other(us);
  const near = pos.board.pawn.diff(forwardRanks(them, ksq));
  let out: Score = [5, 5];
  const centre = clamp(file(ksq), 1, 6);
  for (let f = centre - 1; f <= centre + 1; f++) {
    // The pawn of each side nearest to our back rank.
    const nearest = (c: Color) => {
      const p = near.intersect(pos.board[c]).intersect(F[f]!);
      const s = us === 'white' ? p.first() : p.last();
      return s === undefined ? 0 : relRank(us, s);
    };
    const [ours, theirs] = [nearest(us), nearest(them)];
    const d = queenside(f);
    out = add(out, [SHELTER[d]![ours]!, 0]);
    if (ours && ours === theirs - 1) out = add(out, [82, 82], theirs === 2 ? -1 : 0);
    else out = add(out, [STORM[d]![theirs]!, 0], -1);
  }
  return out;
}

function kingSafety(pos: Chess, us: Color, ksq: Square): Score {
  const back = us === 'white' ? 0 : 56;
  let best = shelter(pos, us, ksq);
  for (const [rook, to] of [[7, 6], [0, 2]] as const) {
    if (!pos.castles.castlingRights.has(back + rook)) continue;
    const s = shelter(pos, us, back + to);
    if (s[0] > best[0]) best = s;
  }
  const pawns = pos.board.pieces(us, 'pawn');
  const dist = pawns.isEmpty() ? 0 : Math.min(...[...pawns].map((s) => distance(ksq, s)));
  return add(best, [0, 16 * dist], -1);
}
