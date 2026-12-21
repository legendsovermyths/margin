import type { Position } from 'chessops/chess';
import { attacks, between, ray } from 'chessops/attacks';
import { SquareSet } from 'chessops/squareSet';
import type { Color as CColor, Role, Square } from 'chessops/types';
import { makeSquare, squareRank } from 'chessops/util';
import { PIECE_VALUE } from '../chess/material';
import { lineMaterial } from '../chess/line';
import { legalMoveFromUci, pvToSan, tryPositionFromFen } from '../chess/position';
import { see } from '../chess/see';

export type MotifKind =
  | 'mate'
  | 'back-rank-mate'
  | 'mate-threat'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'discovered-attack'
  | 'discovered-check'
  | 'double-check'
  | 'hanging'
  | 'promotion'
  | 'underpromotion';

export interface PieceRef {
  role: Role;
  square: string;
  color: 'w' | 'b';
}

export interface Motif {
  kind: MotifKind;
  /** The piece performing the tactic. */
  by?: PieceRef;
  /** Pieces targeted (forked, pinned, skewered, won). */
  targets: PieceRef[];
  /** The line demonstrating it, in SAN, starting with the move itself. */
  lineSan: string[];
  /** Verified material gain for the side making the move (points), when relevant. */
  gain?: number;
  /** For mate threats: mate in N. */
  mateIn?: number;
}

/** Plies of the engine line a motif's gain is counted over (more while captures continue). */
const VERIFY_PLIES = 4;

const ref = (pos: Position, sq: Square): PieceRef => ({
  role: pos.board.getRole(sq)!,
  square: makeSquare(sq),
  color: pos.board.getColor(sq) === 'white' ? 'w' : 'b',
});

const isSlider = (r: Role | undefined) => r === 'bishop' || r === 'rook' || r === 'queen';

function attacksFrom(pos: Position, sq: Square): SquareSet {
  const p = pos.board.get(sq);
  return p ? attacks(p, sq, pos.board.occupied) : SquareSet.empty();
}

const dist = (a: Square, b: Square) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));

/** First occupied square beyond `through` on the line from `from` (same direction). */
function nextPieceBeyond(pos: Position, from: Square, through: Square): Square | undefined {
  const d0 = dist(from, through);
  let best: Square | undefined;
  for (const sq of ray(from, through)) {
    // Only squares on the far side of `through`.
    if (dist(from, sq) <= d0 || dist(through, sq) >= dist(from, sq)) continue;
    if (!pos.board.occupied.has(sq)) continue;
    if (best === undefined || dist(through, sq) < dist(through, best)) best = sq;
  }
  return best;
}

function lineSan(fen: string, moves: readonly string[], plies: number): string[] {
  return pvToSan(fen, moves, Math.max(1, plies));
}

export interface TagOptions {
  /** Forced mate length counted from this move (mover mates in N), from the engine. */
  mateInAfter?: number;
  /** The opponent's previous move (UCI); captures back on its square are recaptures, not wins. */
  prevUci?: string;
  /** What that move captured (null: nothing). Taking back is only a "recapture" when it is a
   *  roughly even trade; winning a queen that just grabbed a pawn is winning a hanging piece. */
  prevCaptured?: Role | null;
}

/**
 * Tag the tactical motifs created by playing `uci` from `fen`, verified
 * against the continuation `pv` (the engine's best line after the move).
 * Every motif is derived from board geometry plus a material check along the
 * line; nothing is inferred from evaluation alone except mate threats.
 */
export function tagMove(fen: string, uci: string, pv: readonly string[], opts: TagOptions = {}): Motif[] {
  const before = tryPositionFromFen(fen);
  if (!before) return [];
  const move = legalMoveFromUci(before, uci);
  if (!move) return [];
  const mover = before.turn;
  const opp: CColor = mover === 'white' ? 'black' : 'white';
  const after = before.clone();
  after.play(move);
  const line = [uci, ...pv];
  const verified = lineMaterial(fen, line, VERIFY_PLIES);
  const out: Motif[] = [];
  const movedRole = after.board.getRole(move.to)!;
  const moved = ref(after, move.to);

  if (move.promotion) {
    out.push({ kind: move.promotion === 'queen' ? 'promotion' : 'underpromotion', by: moved, targets: [], lineSan: lineSan(fen, line, 1) });
  }

  if (after.isCheckmate()) {
    const king = after.board.kingOf(opp)!;
    const backRank = opp === 'white' ? 0 : 7;
    const checkers = after.kingAttackers(king, mover, after.board.occupied);
    const onBackRank = squareRank(king) === backRank;
    const rankChecker = [...checkers].some((sq) => {
      const r = after.board.getRole(sq);
      return (r === 'rook' || r === 'queen') && squareRank(sq) === backRank;
    });
    // King hemmed in by its own pieces on the rank in front of it.
    const frontRank = backRank === 0 ? 1 : 6;
    const hemmed = [...SquareSet.fromRank(frontRank)]
      .filter((sq) => Math.abs((sq & 7) - (king & 7)) <= 1)
      .every((sq) => after.board[opp].has(sq));
    const kind = onBackRank && rankChecker && hemmed ? 'back-rank-mate' : 'mate';
    out.push({ kind, by: moved, targets: [ref(after, king)], lineSan: lineSan(fen, line, 1) });
    return out;
  }
  if (opts.mateInAfter !== undefined && opts.mateInAfter > 0 && opts.mateInAfter <= 5) {
    out.push({
      kind: 'mate-threat',
      by: moved,
      targets: [],
      lineSan: lineSan(fen, line, opts.mateInAfter * 2 - 1),
      mateIn: opts.mateInAfter,
    });
  }

  const oppKing = after.board.kingOf(opp);
  if (oppKing !== undefined && after.isCheck()) {
    const checkers = after.kingAttackers(oppKing, mover, after.board.occupied);
    if (checkers.size() >= 2) {
      out.push({ kind: 'double-check', by: moved, targets: [ref(after, oppKing)], lineSan: lineSan(fen, line, verified.plies), gain: verified.net });
    } else if (!checkers.has(move.to)) {
      const checker = checkers.first()!;
      out.push({ kind: 'discovered-check', by: ref(after, checker), targets: [ref(after, oppKing)], lineSan: lineSan(fen, line, verified.plies), gain: verified.net });
    }
  }

  const gainOk = verified.net >= 2;
  const value = (sq: Square) => {
    const r = after.board.getRole(sq)!;
    return r === 'king' ? 100 : PIECE_VALUE[r];
  };

  // Fork: the moved piece attacks two or more worthwhile targets and the line wins material.
  if (gainOk) {
    const targets: Square[] = [];
    for (const sq of attacksFrom(after, move.to).intersect(after.board[opp])) {
      const isKing = after.board.getRole(sq) === 'king';
      const worthwhile = isKing || value(sq) > PIECE_VALUE[movedRole] || see(after.board, sq, mover) > 0;
      if (worthwhile && value(sq) >= 3) targets.push(sq);
    }
    if (targets.length >= 2) {
      targets.sort((a, b) => value(b) - value(a));
      out.push({ kind: 'fork', by: moved, targets: targets.map((s) => ref(after, s)), lineSan: lineSan(fen, line, verified.plies), gain: verified.net });
    }
  }

  // Pins and skewers created by the moved slider.
  if (isSlider(movedRole)) {
    for (const sq of attacksFrom(after, move.to).intersect(after.board[opp])) {
      const behind = nextPieceBeyond(after, move.to, sq);
      if (behind === undefined || after.board.getColor(behind) !== opp) continue;
      const front = value(sq);
      const back = value(behind);
      const absolute = after.board.getRole(behind) === 'king';
      // Pinned pawns are rarely instructive; only pieces count.
      if (front < 3) continue;
      if (absolute || (back > front && back >= 5)) {
        // Absolute pins always count; relative pins only when they pay off.
        if (absolute || see(after.board, sq, mover) > 0 || gainOk) {
          out.push({ kind: 'pin', by: moved, targets: [ref(after, sq), ref(after, behind)], lineSan: lineSan(fen, line, verified.plies), gain: verified.net });
        }
      } else if (front > back && back >= 3 && gainOk) {
        out.push({ kind: 'skewer', by: moved, targets: [ref(after, sq), ref(after, behind)], lineSan: lineSan(fen, line, verified.plies), gain: verified.net });
      }
    }
  }

  // Discovered attack: another friendly slider newly attacks a valuable piece through the vacated square.
  if (gainOk && !out.some((m) => m.kind === 'discovered-check')) {
    for (const s of after.board[mover].intersect(after.board.bishop.union(after.board.rook).union(after.board.queen))) {
      if (s === move.to) continue;
      const newly = attacksFrom(after, s).diff(attacksFrom(before, s)).intersect(after.board[opp]);
      for (const t of newly) {
        if (!between(s, t).has(move.from) || value(t) < 3) continue;
        out.push({ kind: 'discovered-attack', by: ref(after, s), targets: [ref(after, t)], lineSan: lineSan(fen, line, verified.plies), gain: verified.net });
      }
    }
  }

  // Winning a piece the opponent left en prise (a recapture is just completing a trade).
  const captured = before.board.get(move.to);
  const onSameSquare = opts.prevUci?.slice(2, 4) === uci.slice(2, 4);
  const isRecapture =
    onSameSquare &&
    !!captured &&
    (opts.prevCaptured === undefined || (opts.prevCaptured !== null && PIECE_VALUE[opts.prevCaptured] >= PIECE_VALUE[captured.role] - 1));
  if (
    captured &&
    captured.color === opp &&
    captured.role !== 'pawn' &&
    !isRecapture &&
    see(before.board, move.to, mover) >= 2 &&
    verified.net >= 2
  ) {
    out.push({
      kind: 'hanging',
      by: moved,
      targets: [{ role: captured.role, square: makeSquare(move.to), color: opp === 'white' ? 'w' : 'b' }],
      lineSan: lineSan(fen, line, verified.plies),
      gain: verified.net,
    });
  }

  return dedupe(out);
}

function dedupe(ms: Motif[]): Motif[] {
  const seen = new Set<string>();
  return ms.filter((m) => {
    const k = `${m.kind}|${m.by?.square}|${m.targets.map((t) => t.square).join(',')}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Pieces of the side that just moved which the opponent can now win by capture (SEE ≥ 2). */
export function hangingAfter(fenAfter: string): PieceRef[] {
  const pos = tryPositionFromFen(fenAfter);
  if (!pos) return [];
  const victim: CColor = pos.turn === 'white' ? 'black' : 'white';
  const out: PieceRef[] = [];
  for (const sq of pos.board[victim].diff(pos.board.king)) {
    if (see(pos.board, sq, pos.turn) >= 2) out.push(ref(pos, sq));
  }
  return out;
}

export const MOTIF_LABEL: Record<MotifKind, string> = {
  mate: 'Checkmate',
  'back-rank-mate': 'Back-rank mate',
  'mate-threat': 'Mating attack',
  fork: 'Fork',
  pin: 'Pin',
  skewer: 'Skewer',
  'discovered-attack': 'Discovered attack',
  'discovered-check': 'Discovered check',
  'double-check': 'Double check',
  hanging: 'Hanging piece',
  promotion: 'Promotion',
  underpromotion: 'Underpromotion',
};
