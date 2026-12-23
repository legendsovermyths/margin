import { makeSan } from 'chessops/san';
import { fenOf, legalMoveFromUci, positionFromFen, standardUci } from '../chess/position';
import { flipCategory } from '../chess/outcome';
import { gamePositions, type EvalPosition } from '../engine/requests';
import { LICHESS_CURVE, curveForRating } from '../maths/winprob';
import type { EngineEval, Game, MoveClass, Ply, TablebaseResult } from '../types';
import { classifyMove, type Classification, type ClassifyInput } from './classify';

/** A reviewed game: what grading any move in it needs. */
export interface GradedGame {
  game: Pick<Game, 'white' | 'black' | 'initialFen'>;
  plies: readonly Ply[];
  /** Evaluations of positions 0..N. */
  evals: readonly EngineEval[];
  moves: readonly Pick<Classification, 'loss'>[];
  ratingAware: boolean;
}

/** What grading a move at ply `i` shares, whether it was played in the game or tried afterwards. */
export function gradingContext(g: GradedGame, i: number): Pick<ClassifyInput, 'color' | 'fenBefore' | 'legalMoveCount' | 'before' | 'prev' | 'curve'> {
  const p = g.plies[i]!;
  const prev = g.plies[i - 1];
  const prevMove = g.moves[i - 1];
  return {
    color: p.color,
    fenBefore: p.fenBefore,
    legalMoveCount: p.legalMoveCount,
    before: g.evals[i]!,
    prev: prev && prevMove ? { uci: prev.uci, isCapture: prev.isCapture, loss: prevMove.loss, before: g.evals[i - 1]! } : undefined,
    curve: g.ratingAware ? curveForRating((p.color === 'w' ? g.game.white : g.game.black).rating) : LICHESS_CURVE,
  };
}

/** A move tried instead of the one played at a ply. */
export interface Attempt {
  uci: string;
  san: string;
  fen: string;
  promotion: boolean;
  /** The position after it, as the engine should be asked about it. */
  position: EvalPosition;
}

/** Undefined when the move isn't legal. `uci` may use either castling notation. */
export function attemptAt(g: Pick<GradedGame, 'game' | 'plies'>, i: number, uci: string): Attempt | undefined {
  const pos = positionFromFen(g.plies[i]!.fenBefore);
  const move = legalMoveFromUci(pos, uci);
  if (!move) return undefined;
  const san = makeSan(pos, move);
  const std = standardUci(pos, move);
  pos.play(move);
  const fen = fenOf(pos);
  // Repeating a position for the third time is a draw here just as it would have been in the game.
  const position = gamePositions(g.game.initialFen, [...g.plies.slice(0, i), { uci: std, fenAfter: fen }], '1/2-1/2').at(-1)!;
  return { uci: std, san, fen, promotion: !!move.promotion, position };
}

const RIGHT: ReadonlySet<MoveClass> = new Set(['brilliant', 'great', 'best', 'excellent']);

/**
 * Grade a retried move exactly as the review would have graded it in the
 * game. It is right when it rates Excellent or better.
 */
export function judgeAttempt(
  g: GradedGame,
  i: number,
  attempt: Attempt,
  after: EngineEval,
  tablebase: { before?: TablebaseResult | null; after?: TablebaseResult | null } = {},
): Classification & { correct: boolean } {
  const c = classifyMove({
    ...gradingContext(g, i),
    uci: attempt.uci,
    inBook: false,
    isPromotion: attempt.promotion,
    after,
    tablebase:
      tablebase.before && (tablebase.after || attempt.position.drawn)
        ? { before: tablebase.before.category, after: attempt.position.drawn ? 'draw' : flipCategory(tablebase.after!.category) }
        : undefined,
  });
  return { ...c, correct: RIGHT.has(c.cls) };
}
