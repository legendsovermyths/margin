import { makeSan } from 'chessops/san';
import { fenOf, legalMoveFromUci, standardUci, tryPositionFromFen } from '../chess/position';

/**
 * A line the user plays on the Review board that leaves the game. It branches
 * after `fromPly` game moves and is one line only: playing a different move
 * part-way through replaces what followed.
 */
export interface VariationMove {
  uci: string;
  san: string;
  /** Position after the move. */
  fen: string;
  fenBefore: string;
  check: boolean;
  capture: boolean;
  mate: boolean;
}

export interface Variation {
  fromPly: number;
  startFen: string;
  moves: VariationMove[];
  /** How many of `moves` are on the board (1..moves.length while exploring). */
  at: number;
}

export type PlayResult =
  /** The move is the game's next move: step forward in the game instead. */
  | { kind: 'game' }
  | { kind: 'variation'; variation: Variation }
  | { kind: 'illegal' };

/** The position the board shows: the variation's current move, or `gameFen` when not exploring. */
export function variationFen(v: Variation | undefined, gameFen: string): string {
  if (!v) return gameFen;
  return v.at === 0 ? v.startFen : v.moves[v.at - 1]!.fen;
}

function makeMove(fen: string, uci: string): VariationMove | undefined {
  const pos = tryPositionFromFen(fen);
  if (!pos) return undefined;
  const m = legalMoveFromUci(pos, uci);
  if (!m) return undefined;
  const std = standardUci(pos, m);
  const target = pos.board.get(m.to);
  const enPassant = pos.board.get(m.from)?.role === 'pawn' && m.to === pos.epSquare;
  const capture = (!!target && target.color !== pos.turn) || enPassant;
  const san = makeSan(pos, m);
  pos.play(m);
  return { uci: std, san, fen: fenOf(pos), fenBefore: fen, check: pos.isCheck(), capture, mate: pos.isCheckmate() };
}

/** The moves of a line with the position after each; stops at the first illegal one. */
export function lineMoves(fen: string, ucis: readonly string[]): VariationMove[] {
  const out: VariationMove[] = [];
  for (const uci of ucis) {
    const m = makeMove(out.at(-1)?.fen ?? fen, uci);
    if (!m) break;
    out.push(m);
  }
  return out;
}

/**
 * Play `uci` on the Review board. `cursor` is the game ply shown, `gameFen` its
 * position and `gameNext` the game's next move in standard UCI, if any.
 */
export function playMove(v: Variation | undefined, ctx: { cursor: number; gameFen: string; gameNext?: string }, uci: string): PlayResult {
  const fen = variationFen(v, ctx.gameFen);
  const mv = makeMove(fen, uci);
  if (!mv) return { kind: 'illegal' };
  if (!v) {
    if (ctx.gameNext && mv.uci === ctx.gameNext) return { kind: 'game' };
    return { kind: 'variation', variation: { fromPly: ctx.cursor, startFen: ctx.gameFen, moves: [mv], at: 1 } };
  }
  // Same as the move already next in the line: just step forward.
  if (v.moves[v.at]?.uci === mv.uci) return { kind: 'variation', variation: { ...v, at: v.at + 1 } };
  return { kind: 'variation', variation: { ...v, moves: [...v.moves.slice(0, v.at), mv], at: v.at + 1 } };
}

/** Step through the variation. Stepping back past its first move leaves it (returns undefined). */
export function stepVariation(v: Variation, dir: 1 | -1): Variation | undefined {
  const at = v.at + dir;
  if (at <= 0) return undefined;
  return { ...v, at: Math.min(at, v.moves.length) };
}

/** Jump to the position after the `n`-th variation move (1-based). */
export function gotoVariation(v: Variation, n: number): Variation {
  return { ...v, at: Math.max(1, Math.min(n, v.moves.length)) };
}

/** Move-number label per move: "14." before White's moves, "14…" on a first move by Black, else "". */
export function variationLabels(v: Variation): string[] {
  return v.moves.map((m, i) => {
    const parts = m.fenBefore.split(' ');
    const n = Number(parts[5]) || 1;
    if (parts[1] === 'w') return `${n}.`;
    return i === 0 ? `${n}…` : '';
  });
}
