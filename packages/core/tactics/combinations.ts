import type { Position } from 'chessops/chess';
import { attacks, between } from 'chessops/attacks';
import type { Color as CColor, NormalMove, Role, Square } from 'chessops/types';
import { makeSquare, parseSquare } from 'chessops/util';
import { lineMaterial } from '../chess/line';
import { PIECE_VALUE } from '../chess/material';
import { legalMoveFromUci, pvPositions } from '../chess/position';
import { attackersTo, see } from '../chess/see';
import type { PieceRef } from './motifs';

/**
 * Tactics that take two moves: the first makes the second work. Each is read
 * off a line that was actually calculated, so it says how the line wins, never
 * how one might.
 */
export type CombinationKind =
  | 'removes-defender'
  | 'deflection'
  | 'attraction'
  | 'interference'
  | 'clearance'
  | 'in-between'
  | 'x-ray'
  | 'trapped'
  | 'en-passant'
  | 'queening'
  | 'sacrifice';

export interface Combination {
  kind: CombinationKind;
  by: PieceRef;
  /** The piece won, or the king; for a removed or lured defender, what it was guarding. */
  target?: PieceRef;
  /** The defender that is taken, lured or cut off. */
  defender?: PieceRef;
  /** The square that is cleared, guarded or queened on. */
  square?: string;
  /** Which move of the line carries it out (0: the first). */
  at: number;
}

const other = (c: CColor): CColor => (c === 'white' ? 'black' : 'white');
const ref = (pos: Position, sq: Square): PieceRef => ({ role: pos.board.getRole(sq)!, square: makeSquare(sq), color: pos.board.getColor(sq) === 'white' ? 'w' : 'b' });
const valueAt = (pos: Position, sq: Square) => {
  const r = pos.board.getRole(sq);
  return r ? PIECE_VALUE[r] : 0;
};
const isSlider = (r: Role | undefined) => r === 'bishop' || r === 'rook' || r === 'queen';
const guards = (pos: Position, from: Square, to: Square) => {
  const p = pos.board.get(from);
  return !!p && attacks(p, from, pos.board.occupied).has(to);
};

/**
 * The combinations that start with `moves[0]`. `prevUci` is the opponent's
 * move before it. A combination needs the line to win at least two points, or
 * to mate.
 */
export function combinations(fen: string, moves: readonly string[], prevUci?: string): Combination[] {
  const ps = pvPositions(fen, moves, Math.min(moves.length, 9));
  const before = ps[0];
  const after = ps[1];
  const m0 = before && (legalMoveFromUci(before, moves[0]!) as NormalMove | undefined);
  if (!before || !after || !m0) return [];
  const me = before.turn;
  const opp = other(me);
  const mates = ps.some((p) => p.isCheckmate() && p.turn === opp);
  const net = lineMaterial(fen, moves, 6).net;
  const out: Combination[] = [];
  if (!mates && net < 2) return out;

  const castles = before.board.getRole(m0.from) === 'king' && before.board.getColor(m0.to) === me;
  if (castles) return out;
  const by = ref(after, m0.to);
  const taken = before.board.getColor(m0.to) === opp ? ref(before, m0.to) : undefined;
  const enPassant = before.board.getRole(m0.from) === 'pawn' && !taken && (m0.from & 7) !== (m0.to & 7);
  if (enPassant) out.push({ kind: 'en-passant', by, at: 0 });

  const m1 = ps[2] && (legalMoveFromUci(after, moves[1]!) as NormalMove | undefined);
  const m2 = ps[3] && (legalMoveFromUci(ps[2]!, moves[2]!) as NormalMove | undefined);

  // ---- A piece with nowhere to go ----
  const trapped = trappedBy(before, after, moves.slice(1), opp);
  if (trapped !== undefined) out.push({ kind: 'trapped', by, target: ref(after, trapped), at: 0 });

  // ---- A pawn that queens and stays ----
  for (let j = 2; j <= Math.min(6, moves.length - 1); j += 2) {
    const pos = ps[j];
    const next = ps[j + 1];
    const m = pos && (legalMoveFromUci(pos, moves[j]!) as NormalMove | undefined);
    if (!pos || !next || !m?.promotion) continue;
    const back = moves[j + 1]?.slice(2, 4) === makeSquare(m.to);
    if (!back && net >= 4) out.push({ kind: 'queening', by: { role: 'pawn', square: makeSquare(m.from), color: me === 'white' ? 'w' : 'b' }, square: makeSquare(m.to), at: j });
    break;
  }

  if (!m1 || !m2 || !ps[2] || !ps[3]) return out;
  const p2 = ps[2];
  const p3 = ps[3];
  const mover = p2.board.getRole(m2.from);
  const isMate = p3.isCheckmate();
  const goal = p2.board.getColor(m2.to) === opp ? ref(p2, m2.to) : undefined;
  /** The second move takes something for good. */
  const wins = !!goal && goal.role !== 'pawn' && see(p2.board, m2.to, me) >= 2;
  /** The same square was held before: taking there didn't pay. */
  const held = see(before.board, m2.to, me) <= 0;
  const sameTarget = !!goal && before.board.getRole(m2.to) === goal.role && before.board.getColor(m2.to) === opp;

  // ---- Taking the piece that guards another ----
  // By another piece: one that takes twice is only on a good run.
  if (taken && wins && sameTarget && held && m2.to !== m0.to && m2.from !== m0.to && attackersTo(before.board, m2.to, opp).has(m0.to)) {
    out.push({ kind: 'removes-defender', by, target: goal, defender: taken, at: 2 });
  }

  const d = m1.from;
  const lured = after.board.get(d);
  const takesUs = m1.to === m0.to;
  // A king that only steps out of check wasn't lured, and taking what stepped in between is taking that.
  const forced = takesUs || (after.isCheck() && lured?.role !== 'king');
  if (lured && forced && m2.to !== m0.to && m2.to !== m1.to) {
    const guarded = guards(before, d, m2.to) || (lured.role === 'king' && attackersTo(before.board, m2.to, opp).has(d));
    const still = guards(p2, m1.to, m2.to);
    if (guarded && !still && ((wins && sameTarget && held) || isMate || !!m2.promotion)) {
      out.push({ kind: 'deflection', by, defender: ref(after, d), ...(goal ? { target: goal } : {}), square: makeSquare(m2.to), at: 2 });
    }
  }

  // ---- Luring the king, queen or rook onto a square where it is hit ----
  if (lured && takesUs && m2.to !== m1.to && (lured.role === 'king' || lured.role === 'queen' || lured.role === 'rook')) {
    const hit = lured.role === 'king' ? p3.isCheck() : guards(p3, m2.to, m1.to);
    const onlyNow = lured.role !== 'king' || !guards(before, m2.from, m2.to) || attackersTo(p3.board, m1.to, me).nonEmpty();
    if (hit && onlyNow && valueAt(before, m0.from) > (taken ? PIECE_VALUE[taken.role] : 0)) {
      if (lured.role === 'king' || wonLater(ps, moves, m1.to, me)) out.push({ kind: 'attraction', by, target: { ...ref(after, d), square: makeSquare(m1.to) }, square: makeSquare(m1.to), at: 2 });
    }
  }

  // ---- Stepping between a piece and what it guards ----
  if (wins && sameTarget && held && m2.to !== m0.to) {
    for (const s of attackersTo(before.board, m2.to, opp)) {
      if (s === m0.to || !isSlider(before.board.getRole(s)) || !between(s, m2.to).has(m0.to)) continue;
      if (p2.board.get(s)?.role !== before.board.getRole(s) || p2.board.getColor(s) !== opp) continue;
      out.push({ kind: 'interference', by, target: goal, defender: ref(before, s), at: 2 });
      break;
    }
  }

  // ---- Getting out of another piece's way ----
  if (!taken && m2.from !== m0.to && (m2.to === m0.from || between(m2.from, m2.to).has(m0.from)) && isSlider(mover) && !goal && (isMate || p3.isCheck() || !!m2.promotion)) {
    const through = between(m2.from, m2.to).has(m0.from);
    const wasThere = before.board.get(m2.from)?.role === mover && before.board.getColor(m2.from) === me;
    if (wasThere && (through || m2.to === m0.from)) out.push({ kind: 'clearance', by, target: ref(p2, m2.from), square: makeSquare(m0.from), at: 2 });
  }

  // ---- Something else first, then taking back ----
  const x = prevUci ? parseSquare(prevUci.slice(2, 4)) : undefined;
  if (x !== undefined && m0.to !== x && m2.to === x && before.board.getColor(x) === opp && see(before.board, x, me) >= 1 && [...attackersTo(before.board, x, me)].some((s) => legalMoveFromUci(before, makeSquare(s) + makeSquare(x)))) {
    if (after.isCheck() || taken || valueThreat(before, after, m0.to, opp)) out.push({ kind: 'in-between', by, target: ref(before, x), at: 2 });
  }

  // ---- Backing a piece up through an enemy one ----
  if (m0.to === m1.to && m2.to === m0.to && isSlider(mover) && before.board.getRole(m2.from) === mover && between(m2.from, m0.to).has(m1.from)) {
    out.push({ kind: 'x-ray', by: ref(p2, m2.from), defender: ref(before, m1.from), square: makeSquare(m0.to), at: 2 });
  }

  // ---- Giving something up for it ----
  const given = takesUs ? valueAt(after, m0.to) - (taken ? PIECE_VALUE[taken.role] : 0) : 0;
  const backAtOnce = m2.to === m0.to;
  if (given >= 2 && !backAtOnce) out.push({ kind: 'sacrifice', by: { ...by, role: before.board.getRole(m0.from)! }, at: 0 });
  return out;
}

/** The moved piece now attacks something worth more than itself, or something loose. */
function valueThreat(before: Position, after: Position, from: Square, opp: CColor): boolean {
  const p = after.board.get(from)!;
  for (const t of attacks(p, from, after.board.occupied).intersect(after.board[opp])) {
    if (PIECE_VALUE[after.board.getRole(t)!] >= 3 && see(after.board, t, p.color) >= 2 && see(before.board, t, p.color) < 2) return true;
  }
  return false;
}

/** Is the piece standing on `sq` after the reply taken by `me` later in the line, following it if it moves? */
function wonLater(ps: readonly Position[], moves: readonly string[], sq: Square, me: CColor): boolean {
  let at = sq;
  for (let j = 2; j < Math.min(moves.length, 7) && ps[j + 1]; j++) {
    const m = legalMoveFromUci(ps[j]!, moves[j]!) as NormalMove | undefined;
    if (!m) return false;
    if (ps[j]!.turn === me) {
      if (m.to === at) return true;
    } else if (m.from === at) at = m.to;
  }
  return false;
}

/** An enemy piece the move attacks that has no way out, and that the line then takes. */
function trappedBy(before: Position, after: Position, rest: readonly string[], opp: CColor): Square | undefined {
  if (after.isCheck()) return undefined;
  const me = other(opp);
  let best: Square | undefined;
  for (const sq of after.board[opp].diff(after.board.pawn).diff(after.board.king)) {
    if (best !== undefined && valueAt(after, best) >= valueAt(after, sq)) continue;
    // It was fine where it stood until this move, or had somewhere to go.
    if (see(after.board, sq, me) < 2 || see(before.board, sq, me) >= 2) continue;
    // Pinned to its king is a pin.
    const could = attacks(after.board.get(sq)!, sq, after.board.occupied).diff(after.board[opp]);
    if (could.diff(after.dests(sq)).nonEmpty()) continue;
    const free = [...after.dests(sq)].some((to) => {
      const next = after.clone();
      const gain = valueAt(after, to);
      next.play({ from: sq, to });
      return see(next.board, to, me) - gain < 2;
    });
    if (free) continue;
    let at = sq;
    let pos = after.clone();
    for (const u of rest.slice(0, 6)) {
      const m = legalMoveFromUci(pos, u) as NormalMove | undefined;
      if (!m) break;
      if (pos.turn === me && m.to === at) {
        best = sq;
        break;
      }
      if (pos.turn === opp && m.from === at) at = m.to;
      pos = pos.clone();
      pos.play(m);
    }
  }
  return best;
}
