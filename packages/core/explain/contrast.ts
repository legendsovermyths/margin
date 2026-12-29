import type { Chess } from 'chessops/chess';
import { attacks, kingAttacks } from 'chessops/attacks';
import { SquareSet } from 'chessops/squareSet';
import type { Color as CColor, NormalMove, Role, Square } from 'chessops/types';
import { makeSquare, parseSquare, squareFile, squareRank } from 'chessops/util';
import { isCaptureMove } from '../chess/line';
import { PIECE_VALUE, materialFor } from '../chess/material';
import { legalMoveFromUci, pvPositions, pvToSan, tryPositionFromFen } from '../chess/position';
import { attackersTo, see } from '../chess/see';
import { isPassed } from '../ideas/ideas';
import type { Phase } from '../phase/divider';
import type { PieceRef } from '../tactics/motifs';
import type { Lines } from './agree';

/**
 * What separates the move played from the better one, when it isn't material
 * or a tactic: the king that is let in, the pawn that starts to run, the
 * square that is no longer guarded. Each is read off the board and the lines
 * the engine calculated. It has to be there in every search of its own move
 * and in none of the other's, so it is a difference between the two and not
 * only something that is true.
 */
export type HarmKind =
  /** The check, or the move, sends their king where it wants to be. */
  | 'king-helped'
  /** Their passed pawn moves on, close to queening. */
  | 'pawn-runs'
  /** Stopping their passed pawn costs a piece. */
  | 'pawn-costs'
  /** The piece that moved was guarding a square they now use. */
  | 'leaves-square'
  /** The piece that moved is attacked by something smaller and has to move again. */
  | 'chased'
  /** Trading pieces while behind in material. */
  | 'trades-behind'
  /** The king can't castle any more. */
  | 'king-stays';

export type GainKind =
  | 'king-joins'
  | 'guards-ahead'
  | 'stops-pawn'
  | 'pushes-pawn'
  | 'rook-behind'
  | 'catches-pawn'
  | 'opposition'
  | 'trades-ahead'
  | 'chases'
  | 'castles-soon'
  | 'frees-piece'
  | 'wakes-piece'
  | 'pawn-break'
  | 'joins-attack'
  | 'prevents';

export interface Contrast<K = HarmKind | GainKind> {
  kind: K;
  /** The piece it is about. */
  piece?: PieceRef;
  /** The other piece involved: the pawn helped, the piece it costs, the piece chased. */
  target?: PieceRef;
  square?: string;
  /** The move that shows it (SAN). */
  san?: string;
  /** For a king: off the back rank, beside its own pawn, near an enemy one, or toward the middle. */
  how?: 'off-back' | 'supports' | 'escorts' | 'hunts' | 'centre';
}

export interface ContrastInput {
  fenBefore: string;
  phase: Phase;
  /** Searches of the move played and of the better one; each line starts with the move itself. */
  played: Lines;
  best: Lines;
}

export interface Contrasts {
  harms: Contrast<HarmKind>[];
  gains: Contrast<GainKind>[];
}

const other = (c: CColor): CColor => (c === 'white' ? 'black' : 'white');
const dist = (a: Square, b: Square) => Math.max(Math.abs(squareFile(a) - squareFile(b)), Math.abs(squareRank(a) - squareRank(b)));
const rel = (c: CColor, s: Square) => (c === 'white' ? squareRank(s) : 7 - squareRank(s));
const ahead = (c: CColor, s: Square) => s + (c === 'white' ? 8 : -8);
const CENTRE = [27, 28, 35, 36];
const toCentre = (s: Square) => Math.min(...CENTRE.map((c) => dist(c, s)));
const ref = (pos: Chess, s: Square): PieceRef => ({ role: pos.board.getRole(s)!, square: makeSquare(s), color: pos.board.getColor(s) === 'white' ? 'w' : 'b' });
const reach = (pos: Chess, s: Square) => {
  const p = pos.board.get(s);
  return p ? attacks(p, s, pos.board.occupied).diff(pos.board[p.color]) : SquareSet.empty();
};
const guards = (pos: Chess, from: Square, to: Square) => {
  const p = pos.board.get(from);
  return !!p && attacks(p, from, pos.board.occupied).has(to);
};
/** Few enough pieces that kings can walk. */
const kingsWalk = (pos: Chess) => pos.board.queen.isEmpty() && pos.board.rook.union(pos.board.bishop).union(pos.board.knight).size() <= 6;
const passers = (pos: Chess, c: CColor) => [...pos.board.pieces(c, 'pawn')].filter((s) => isPassed(pos, s, c) && !pos.board.pieces(c, 'pawn').has(ahead(c, s)));

interface Line {
  ps: Chess[];
  ms: NormalMove[];
  uci: readonly string[];
}
function read(fen: string, uci: readonly string[], max = 10): Line {
  const ps = pvPositions(fen, uci, max);
  const ms = ps.slice(0, -1).map((p, i) => legalMoveFromUci(p, uci[i]!) as NormalMove);
  return { ps, ms, uci };
}

/** How a king is better on `to` than on `from`. */
function kingGains(pos: Chess, c: CColor, from: Square, to: Square): Pick<Contrast, 'how' | 'target'> | undefined {
  const them = other(c);
  for (const p of passers(pos, c)) {
    if (rel(c, p) < 3) continue;
    if (dist(to, p) === 1 && dist(from, p) > 1) return { how: 'supports', target: ref(pos, p) };
    if (dist(to, ahead(c, p)) <= 1 && dist(from, ahead(c, p)) > 1) return { how: 'escorts', target: ref(pos, p) };
  }
  for (const p of passers(pos, them)) {
    if (rel(them, p) >= 3 && dist(to, ahead(them, p)) < dist(from, ahead(them, p)) && dist(to, ahead(them, p)) <= 2) return { how: 'hunts', target: ref(pos, p) };
  }
  if (rel(c, from) === 0 && rel(c, to) > 0) return { how: 'off-back' };
  if (toCentre(to) < toCentre(from)) return { how: 'centre' };
  return undefined;
}

/** The enemy passed pawn that moves on in the line, and how far. */
function runs(l: Line, c: CColor, from: number, within: number): { at: number; from: Square; to: Square } | undefined {
  for (let j = from; j < Math.min(from + within, l.ms.length); j++) {
    const m = l.ms[j]!;
    const pos = l.ps[j]!;
    if (pos.turn !== c || pos.board.getRole(m.from) !== 'pawn' || !isPassed(pos, m.from, c)) continue;
    if (rel(c, m.to) < 5 || see(l.ps[j + 1]!.board, m.to, other(c)) > 0) continue;
    return { at: j, from: m.from, to: m.to };
  }
  return undefined;
}

export function contrasts(i: ContrastInput): Contrasts {
  const out: Contrasts = { harms: [], gains: [] };
  const played = i.played.filter((l) => l.length > 1).map((l) => read(i.fenBefore, l));
  const best = i.best.filter((l) => l.length > 0).map((l) => read(i.fenBefore, l));
  const before = tryPositionFromFen(i.fenBefore);
  const [p0, b0] = [played[0], best[0]];
  if (!before || !p0?.ps[1] || !b0?.ps[1]) return out;
  const me = before.turn;
  const them = other(me);
  const u = p0.ms[0]!;
  const b = b0.ms[0]!;
  const after = p0.ps[1];
  const afterBest = b0.ps[1];
  const san = (l: Line, j: number) => pvToSan(i.fenBefore, l.uci, j + 1)[j];
  const harm = (kind: HarmKind, x: Omit<Contrast, 'kind'> = {}) => out.harms.push({ kind, ...x });
  const gain = (kind: GainKind, x: Omit<Contrast, 'kind'> = {}) => out.gains.push({ kind, ...x });
  /** The same reply in every search of the move. */
  const reply = played.every((l) => l.uci[1] === p0.uci[1]) ? p0.ms[1] : undefined;
  const castled = (pos: Chess, m: NormalMove) => pos.board.getRole(m.from) === 'king' && pos.board.getColor(m.to) === pos.turn;
  const uMoved = castled(before, u) ? undefined : before.board.getRole(u.from);
  const bMoved = castled(before, b) ? undefined : before.board.getRole(b.from);
  const lead = materialFor(before, me);
  const evenTrade = (l: Line, j: number) => {
    const [pos, m] = [l.ps[j], l.ms[j]];
    if (!pos || !m || !l.ms[j + 1] || l.ms[j + 1]!.to !== m.to || castled(pos, m)) return undefined;
    const [a, t] = [pos.board.getRole(m.from)!, pos.board.getRole(m.to)];
    if (!t || pos.board.getColor(m.to) === pos.turn || PIECE_VALUE[a] < 3 || PIECE_VALUE[a] !== PIECE_VALUE[t]) return undefined;
    return t;
  };

  // ---------- What the move lets happen ----------

  // Their pawn gets through, and stopping it costs a piece.
  const costs = (l: Line) => {
    for (let j = 1; j < Math.min(8, l.ms.length - 2); j += 2) {
      const m = l.ms[j]!;
      if (!m.promotion) continue;
      const taker = l.ms[j + 1]!;
      if (taker.to !== m.to || l.ms[j + 2]!.to !== m.to) return undefined;
      const role = l.ps[j + 1]!.board.getRole(taker.from)!;
      return PIECE_VALUE[role] >= 3 ? { role, first: l.ms.findIndex((x, k) => k % 2 === 1 && l.ps[k]!.board.getRole(x.from) === 'pawn') } : undefined;
    }
    return undefined;
  };
  const cost = played.map(costs);
  if (cost.every((x) => x && x.role === cost[0]!.role) && !best.some((l) => l.ms.slice(0, 9).some((m, k) => k % 2 === 1 && !!m.promotion))) {
    const c = cost[0]!;
    const m = p0.ms[c.first]!;
    harm('pawn-costs', { target: { role: c.role, square: makeSquare(m.to), color: me === 'white' ? 'w' : 'b' }, piece: ref(p0.ps[c.first]!, m.from), san: san(p0, c.first) });
  }

  // Their passed pawn moves on at once, and after the better move it doesn't.
  const run = played.map((l) => runs(l, them, 1, 3));
  if (run.every((r) => r && r.from === run[0]!.from) && !best.some((l) => { const r = runs(l, them, 1, 5); return r && r.from === run[0]!.from; })) {
    const r = run[0]!;
    const king = p0.ps[r.at + 1]!.board.kingOf(them);
    harm('pawn-runs', { piece: ref(after, r.from), square: makeSquare(r.to), san: san(p0, r.at), ...(r.at === 1 && king !== undefined && dist(king, r.to) === 1 ? { how: 'escorts' as const } : {}) });
  }

  // Their king is driven, or let, to a better square.
  if (reply && kingsWalk(after)) {
    const k = after.board.kingOf(them)!;
    if (reply.from === k && after.isCheck() && !best.some((l) => l.ms[1]?.from === k && l.ms[1]?.to === reply.to)) {
      const g = kingGains(after, them, k, reply.to);
      // A king that only steps toward the middle was going there anyway.
      if (g && g.how !== 'off-back' && g.how !== 'hunts') harm('king-helped', { square: makeSquare(reply.to), san: san(p0, 1), ...g });
    }
  }

  // The piece that moved kept them out of a square they now use.
  if (reply && uMoved && uMoved !== 'king' && !after.isCheck() && !isCaptureMove(after, p0.uci[1]!)) {
    const x = reply.to;
    const lands = p0.ps[2]!;
    const alone = attackersTo(before.board, x, me).without(u.from);
    if (guards(before, u.from, x) && !guards(after, u.to, x) && see(lands.board, x, me) <= 0 && (uMoved !== 'pawn' || alone.isEmpty()) && !best.some((l) => l.uci[1] === p0.uci[1])) {
      // Had it stayed, going there would have cost something.
      const stayed = before.board.clone();
      const comer = stayed.take(reply.from);
      if (comer) {
        stayed.set(x, comer);
        if (see(stayed, x, me) >= 1) harm('leaves-square', { piece: ref(before, u.from), square: makeSquare(x), san: san(p0, 1) });
      }
    }
  }

  // Chased by something smaller, and it has to go.
  const chase = (l: Line, mover: CColor, j: number) => {
    // l.ms[j] is the chasing move, made against `mover`'s piece.
    const [pos, m, next] = [l.ps[j + 1], l.ms[j], l.ms[j + 1]];
    if (!pos || !m || !next || pos.isCheck() || pos.board.getColor(next.from) !== mover) return undefined;
    const [hunter, hunted] = [pos.board.getRole(m.to), pos.board.getRole(next.from)];
    if (!hunter || !hunted || hunter === 'king' || hunted === 'king' || hunted === 'pawn' || PIECE_VALUE[hunter] >= PIECE_VALUE[hunted] || !guards(pos, m.to, next.from)) return undefined;
    if (guards(l.ps[j]!, m.from, next.from) || isCaptureMove(pos, l.uci[j + 1]!) || isCaptureMove(l.ps[j]!, l.uci[j]!)) return undefined;
    return next.from;
  };
  if (uMoved && reply && played.every((l) => chase(l, me, 1) === u.to) && !isCaptureMove(before, p0.uci[0]!)) harm('chased', { piece: ref(after, u.to), san: san(p0, 1) });

  if (lead <= -3 && played.every((l) => evenTrade(l, 0)) && !best.some((l) => evenTrade(l, 0))) harm('trades-behind', { target: { role: evenTrade(p0, 0)!, square: makeSquare(u.to), color: them === 'white' ? 'w' : 'b' } });

  const rights = (pos: Chess) => pos.castles.castlingRights.intersect(SquareSet.backrank(me)).nonEmpty();
  const castlesBy = (l: Line, n: number) => l.ms.slice(0, n).some((m, k) => k % 2 === 0 && castled(l.ps[k]!, m));
  if (i.phase !== 'endgame' && rights(before) && before.board.queen.size() === 2) {
    if (played.every((l) => l.ps.length > 4 && !castlesBy(l, 6) && !rights(l.ps[Math.min(6, l.ps.length - 1)]!) && l.ps[Math.min(6, l.ps.length - 1)]!.board.queen.size() === 2) && best.every((l) => castlesBy(l, 9) || rights(l.ps[Math.min(6, l.ps.length - 1)]!)))
      harm('king-stays', uMoved === 'king' || !reply || !p0.ps[2]?.isCheck() ? {} : { san: san(p0, 1) });
  }

  // ---------- What the better move does ----------
  if (b0.uci[0] === p0.uci[0]) return out;
  const bPiece = bMoved && ref(afterBest, b.to);

  if (bMoved === 'king' && kingsWalk(before) && !before.isCheck()) {
    const g = kingGains(before, me, b.from, b.to);
    const k = after.board.kingOf(me)!;
    if (g && !(uMoved === 'king' && kingGains(before, me, u.from, k)?.how === g.how)) gain('king-joins', { square: makeSquare(b.to), ...g });
  }

  // In front of their passed pawn.
  for (const p of passers(before, them)) {
    if (rel(them, p) < 3) continue;
    const stop = ahead(them, p);
    if (bMoved && b.to === stop && u.to !== stop && bMoved !== 'pawn') gain('stops-pawn', { piece: bPiece, target: ref(before, p) });
    else if (bMoved && bMoved !== 'king' && bMoved !== 'pawn' && guards(afterBest, b.to, stop) && !guards(before, b.from, stop) && !(uMoved && guards(after, u.to, stop))) gain('guards-ahead', { square: makeSquare(stop), target: ref(before, p) });
  }
  if (bMoved === 'pawn' && isPassed(before, b.from, me) && rel(me, b.to) >= 4 && see(afterBest.board, b.to, them) <= 0 && !(uMoved === 'pawn' && isPassed(before, u.from, me))) {
    if (best.every((l) => l.ms.slice(1, 6).every((m, k) => k % 2 === 1 || m.to !== b.to))) gain('pushes-pawn', { piece: ref(afterBest, b.to) });
  }
  if (bMoved === 'rook' && i.phase !== 'opening') {
    for (const c of [me, them]) {
      const p = passers(before, c).find((s) => squareFile(s) === squareFile(b.to) && rel(c, s) >= 3 && rel(c, b.to) < rel(c, s) && guards(afterBest, b.to, s));
      if (p === undefined || (squareFile(b.from) === squareFile(b.to) && guards(before, b.from, p))) continue;
      gain('rook-behind', { target: ref(before, p) });
      break;
    }
  }

  // Kings and pawns only: races and the opposition.
  const bare = before.board.occupied.diff(before.board.pawn).size() === 2;
  if (bare) {
    const inSquare = (pos: Chess, k: Square, p: Square, toMove: boolean) => Math.max(Math.abs(squareFile(k) - squareFile(p)), Math.abs(squareRank(k) - (them === 'white' ? 7 : 0))) <= 7 - rel(them, p) + (toMove ? 1 : 0) - (rel(them, p) === 1 ? 1 : 0);
    for (const p of passers(before, them)) {
      if (inSquare(afterBest, afterBest.board.kingOf(me)!, p, false) && !inSquare(after, after.board.kingOf(me)!, p, false)) {
        gain('catches-pawn', { target: ref(before, p) });
        break;
      }
    }
    const opposed = (pos: Chess) => {
      const [x, y] = [pos.board.kingOf(me)!, pos.board.kingOf(them)!];
      return dist(x, y) === 2 && (squareFile(x) === squareFile(y) || squareRank(x) === squareRank(y));
    };
    if (bMoved === 'king' && opposed(afterBest) && !opposed(after)) gain('opposition');
  }

  if (lead >= 3 && best.every((l) => evenTrade(l, 0)) && !played.some((l) => evenTrade(l, 0))) gain('trades-ahead', { target: { role: evenTrade(b0, 0)!, square: makeSquare(b.to), color: them === 'white' ? 'w' : 'b' } });

  if (bMoved && best.length && best.every((l) => chase(l, them, 0) !== undefined && chase(l, them, 0) === chase(b0, them, 0))) gain('chases', { piece: bPiece, target: ref(before, chase(b0, them, 0)!) });

  if (i.phase !== 'endgame' && !castled(before, b) && best.every((l) => castlesBy(l, 4)) && !played.some((l) => castlesBy(l, 8))) {
    const j = b0.ms.findIndex((m, k) => k % 2 === 0 && castled(b0.ps[k]!, m));
    gain('castles-soon', { san: san(b0, j) });
  }

  // A piece that had nowhere to go gets into the game, by its own move or by one that makes room.
  if (bMoved && ['knight', 'bishop', 'rook'].includes(bMoved)) {
    const [was, now] = [reach(before, b.from).size(), reach(afterBest, b.to).size()];
    if (was <= 2 && now >= was + 4 && see(afterBest.board, b.to, them) <= 0) gain('frees-piece', { piece: bPiece });
  }
  if (bMoved === 'pawn') {
    let most: { s: Square; n: number } | undefined;
    for (const s of before.board[me].intersect(before.board.bishop.union(before.board.rook))) {
      const n = reach(afterBest, s).size() - reach(before, s).size();
      if (reach(before, s).size() <= 3 && n >= 3 && (!most || n > most.n) && reach(after, s).size() - reach(before, s).size() < 2) most = { s, n };
    }
    if (most) gain('wakes-piece', { piece: ref(before, most.s) });
    // A pawn against a pawn, that the lines really exchange.
    const hit = [...attacks({ role: 'pawn', color: me }, b.to, afterBest.board.occupied).intersect(before.board.pieces(them, 'pawn'))][0];
    if (hit !== undefined && !isCaptureMove(before, b0.uci[0]!) && see(afterBest.board, b.to, them) <= 0 && best.every((l) => l.ms.slice(1, 6).some((m, k) => (k % 2 === 0 ? m.to === b.to : m.from === b.to) && l.ps[k + 1]!.board.getRole(m.from) === 'pawn'))) gain('pawn-break', { piece: bPiece, target: ref(before, hit) });
  }

  // One more piece near their king.
  if (bMoved && ['knight', 'bishop', 'rook', 'queen'].includes(bMoved) && i.phase !== 'endgame' && before.board.pieces(me, 'queen').nonEmpty()) {
    const k = before.board.kingOf(them)!;
    const zone = kingAttacks(k).with(k);
    const near = (pos: Chess) => [...pos.board[me].diff(pos.board.pawn).diff(pos.board.king)].filter((s) => attacks(pos.board.get(s)!, s, pos.board.occupied).intersects(zone));
    const now = near(afterBest);
    if (now.includes(b.to) && !near(before).includes(b.from) && now.length >= 3 && near(after).length < now.length) gain('joins-attack', { piece: bPiece, target: ref(before, k) });
  }

  // It takes away the reply that hurts.
  if (reply && bMoved && b.to !== reply.from && !after.isCheck() && after.board.getRole(reply.from) !== 'king') {
    const r = p0.uci[1]!;
    const still = legalMoveFromUci(afterBest, r) as NormalMove | undefined;
    const lost = (() => {
      if (!still) return afterBest.board.get(reply.from)?.color === them && !afterBest.isCheck();
      if (isCaptureMove(afterBest, r)) return false;
      const next = afterBest.clone();
      next.play(still);
      const role = next.board.getRole(still.to);
      return !!role && see(next.board, still.to, me) >= Math.max(1, Math.min(3, PIECE_VALUE[role as Role])) && see(p0.ps[2]!.board, reply.to, me) <= 0;
    })();
    if (lost && !isCaptureMove(after, r) && san(p0, 1)) gain('prevents', { san: san(p0, 1), square: makeSquare(parseSquare(r.slice(2, 4))!) });
  }
  return out;
}
