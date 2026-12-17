import type { EngineEval } from '@shared/types';
import { fenOf, pvPositions } from '../chess/position';
import { forSide, lineWinWhite } from '../maths/winprob';

/** The runner-up must be at least this many win-% points worse for a move to be "the" answer. */
export const UNIQUE_GAP = 15;

/**
 * The single clear best move in an evaluated position for `color`, or
 * undefined when the choice is not clear-cut: the top line must beat the
 * second by UNIQUE_GAP win-%, or mate when the second does not, or mate
 * strictly faster. A position with one legal move is not a puzzle step.
 */
export function uniqueBest(ev: EngineEval, color: 'w' | 'b'): string | undefined {
  const [a, b] = ev.lines;
  const move = a?.pvUci[0];
  if (!a || !b || !move) return undefined;
  const mate = (m?: number) => (m === undefined ? undefined : color === 'w' ? m : -m);
  const ma = mate(a.mateWhite);
  const mb = mate(b.mateWhite);
  if (ma !== undefined && ma > 0) return mb === undefined || mb <= 0 || mb > ma ? move : undefined;
  return forSide(lineWinWhite(a), color) - forSide(lineWinWhite(b), color) >= UNIQUE_GAP ? move : undefined;
}

export type Evaluate = (fens: string[], multipv: number) => Promise<EngineEval[]>;

/**
 * Extend a one-move puzzle from your games into a longer line, Lichess-style:
 * the opponent answers with the engine's best reply, and the solver's next
 * move is kept only while it is the unique clear answer. Stops at game end,
 * after `maxExtra` extra solver moves, or at the first non-unique step.
 * `moves` is [opponent's move, solver's move, …] from `fen`.
 */
export async function extendPuzzleLine(fen: string, moves: readonly string[], evaluate: Evaluate, maxExtra = 3): Promise<string[]> {
  const out = [...moves];
  for (let extra = 0; extra < maxExtra; extra++) {
    const line = pvPositions(fen, out);
    if (line.length !== out.length + 1) break;
    const afterSolver = line[line.length - 1]!;
    if (afterSolver.isEnd()) break;
    const [replyEv] = await evaluate([fenOf(afterSolver)], 2);
    const reply = replyEv?.lines[0]?.pvUci[0];
    if (!reply) break;
    const next = pvPositions(fenOf(afterSolver), [reply], 1)[1];
    if (!next || next.isEnd()) break;
    const [solverEv] = await evaluate([fenOf(next)], 2);
    const color = next.turn === 'white' ? 'w' : 'b';
    const move = solverEv && uniqueBest(solverEv, color);
    if (!move) break;
    out.push(reply, move);
  }
  return out;
}
