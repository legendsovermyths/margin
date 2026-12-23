import { fenKey } from '../chess/position';
import type { DrawnBy, GameResult, Ply } from '../types';
import { hashString } from '../lib/hash';

/** One position to evaluate. */
export interface EvalPosition {
  fen: string;
  /** What the evaluation is cached under: everything about the position that can change it. */
  fenKey: string;
  /** The UCI `position` arguments, when the engine needs the moves that led here to see a repetition; else the FEN alone is enough. */
  position?: string;
  /** Search only these moves (a duel between the best move and the one played). */
  only?: string[];
  /** The game ended here in a draw that the board alone doesn't show. */
  drawn?: DrawnBy;
}

/**
 * Cache key for a position on its own. The 50-move counter is part of it:
 * Stockfish scales every evaluation by it, and near 100 it turns a win into a draw.
 */
export function evalKey(fen: string): string {
  return `${fenKey(fen)} ${halfmoves(fen)}`;
}

/** The position with only two moves to choose from. */
export function duelPosition(p: EvalPosition, best: string, played: string): EvalPosition {
  return { ...p, fenKey: `${p.fenKey} only ${best} ${played}`, only: [best, played] };
}

export function evalPosition(fen: string): EvalPosition {
  return { fen, fenKey: evalKey(fen) };
}

function halfmoves(fen: string): number {
  return Number(fen.trim().split(/\s+/)[4]) || 0;
}

const FIFTY_MOVES = 100;

/**
 * The positions 0..N of a game as the engine should see them. Stockfish only
 * treats a repeat of an earlier position as a draw when it has already
 * occurred twice, so the moves are sent from there on; before that the FEN
 * says everything and evaluations stay shared between games.
 *
 * A game that was drawn on its last move by repetition or the 50-move rule
 * is marked as such. One that carried on past a repetition is not cut short.
 */
export function gamePositions(initialFen: string, plies: readonly Pick<Ply, 'uci' | 'fenAfter'>[], result: GameResult): EvalPosition[] {
  const fens = [initialFen, ...plies.map((p) => p.fenAfter)];
  const last = fens.length - 1;
  return fens.map((fen, i) => {
    // Nothing before the last capture or pawn move can occur again.
    const root = Math.max(0, i - halfmoves(fen));
    const seen = new Map<string, number>();
    for (const f of fens.slice(root, i + 1)) seen.set(fenKey(f), (seen.get(fenKey(f)) ?? 0) + 1);

    if (i === last && result === '1/2-1/2') {
      const drawn: DrawnBy | undefined = seen.get(fenKey(fen))! >= 3 ? 'repetition' : halfmoves(fen) >= FIFTY_MOVES ? 'fifty-moves' : undefined;
      if (drawn) return { fen, fenKey: `${evalKey(fen)} ${drawn}`, drawn };
    }
    const twice = [...seen].filter(([, n]) => n >= 2).map(([k]) => k);
    if (!twice.length) return evalPosition(fen);
    const moves = plies.slice(root, i).map((p) => p.uci);
    return { fen, fenKey: `${evalKey(fen)} r${hashString(twice.sort().join('|'))}`, position: `fen ${fens[root]} moves ${moves.join(' ')}` };
  });
}
