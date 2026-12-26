import { makeSan } from 'chessops/san';
import { fenOf, legalMoveFromUci, positionFromFen, standardUci } from '../chess/position';
import { flipCategory } from '../chess/outcome';
import { duelPosition, gamePositions, type EvalPosition } from '../engine/requests';
import { LICHESS_CURVE, curveForRating } from '../maths/winprob';
import { applyLevel, peersFor, stakeOf } from '../level/level';
import { levelFor, lichessRating, type Level } from '../level/rating';
import type { EngineEval, Game, MoveClass, Ply, TablebaseResult } from '../types';
import { needsDuel } from './agreement';
import { THRESHOLDS, classifyMove, type Classification, type ClassifyInput } from './classify';

/** A reviewed game: what grading any move in it needs. */
export interface GradedGame {
  game: Pick<Game, 'white' | 'black' | 'initialFen'> & Partial<Pick<Game, 'source' | 'headers' | 'myColor'>>;
  plies: readonly Ply[];
  /** Evaluations of positions 0..N. */
  evals: readonly EngineEval[];
  moves: readonly Pick<Classification, 'loss'>[];
  level: Level;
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
    curve: g.level === 'strict' ? LICHESS_CURVE : curveForRating(levelFor(g.game, p.color, g.level)),
  };
}

/** Judge a graded move by what the player's peers do, when the human model has said. */
function forLevel(g: Pick<GradedGame, 'game' | 'level'>, p: Pick<Ply, 'color' | 'fenBefore' | 'legalMoveCount'>, uci: string, c: Classification, before: EngineEval, after: EngineEval, probs?: Record<string, number> | null) {
  const strict = g.level === 'strict';
  const rating = strict ? lichessRating(g.game, p.color) : levelFor(g.game, p.color, g.level);
  if (!probs || !rating) return c;
  const isGood = c.isTopMove || c.loss <= THRESHOLDS.excellent;
  return applyLevel(c, { rating, strict, isGood, peers: peersFor(probs, before, p.color, uci, isGood, p.legalMoveCount, c.afterWin), stake: stakeOf(c, p.fenBefore, uci, before, after) });
}

/** Every move of a game, graded in order (a grade can depend on the one before). */
export function gradeGame(
  g: Omit<GradedGame, 'moves'> & { inBook: readonly boolean[]; tablebase?: readonly (ClassifyInput['tablebase'] | null)[]; duels?: readonly (EngineEval | null)[]; human?: readonly (Record<string, number> | null)[] },
): Classification[] {
  const moves: Classification[] = [];
  g.plies.forEach((p, i) => {
    const c = classifyMove({
      ...gradingContext({ ...g, moves }, i),
      uci: p.uci,
      inBook: g.inBook[i] ?? false,
      isPromotion: p.isPromotion,
      after: g.evals[i + 1]!,
      tablebase: g.tablebase?.[i] ?? undefined,
      duel: g.duels?.[i],
    });
    moves.push(forLevel(g, p, p.uci, c, g.evals[i]!, g.evals[i + 1]!, g.human?.[i]));
  });
  return moves;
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
  duel?: EngineEval,
): Classification & { correct: boolean } {
  const c = classifyMove({
    ...gradingContext(g, i),
    uci: attempt.uci,
    inBook: false,
    isPromotion: attempt.promotion,
    after,
    duel,
    tablebase:
      tablebase.before && (tablebase.after || attempt.position.drawn)
        ? { before: tablebase.before.category, after: attempt.position.drawn ? 'draw' : flipCategory(tablebase.after!.category) }
        : undefined,
  });
  return { ...c, correct: RIGHT.has(c.cls) };
}

/** Search for an attempt's verdict and give it, with a second opinion where the review would have asked for one. */
export async function searchAttempt(
  g: GradedGame,
  i: number,
  attempt: Attempt,
  evaluate: (p: EvalPosition) => Promise<EngineEval>,
  tablebase?: { before?: TablebaseResult | null; after?: TablebaseResult | null },
): Promise<{ verdict: Classification & { correct: boolean }; after: EngineEval }> {
  const after = await evaluate(attempt.position);
  const verdict = judgeAttempt(g, i, attempt, after, tablebase);
  const best = g.evals[i]!.lines[0]?.pvUci[0];
  if (!best || !needsDuel(verdict, after)) return { verdict, after };
  const before = gamePositions(g.game.initialFen, g.plies.slice(0, i), '*').at(-1)!;
  return { verdict: judgeAttempt(g, i, attempt, after, tablebase, await evaluate(duelPosition(before, best, attempt.uci))), after };
}
