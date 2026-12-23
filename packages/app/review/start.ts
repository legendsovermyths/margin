import type { AccuracyOutput, ClassifyOutput, ExplainOutput, GameSummary } from '@margin/core/pipeline/passes';
import type { Color, Game, Ply } from '@margin/core/types';
import { isError } from '@margin/core/classify/classify';
import { accuracyContext, guidedMoments, takeawayFrom, wentWell, whatDecided, type Takeaway, type WentWell } from '@margin/core/guide/guide';
import { levelFor, type Level } from '@margin/core/level/rating';
import { resultDetail, resultHeadline } from '../lib/result';

/** What both apps need from a finished review to open it. */
export interface StartInput {
  game: Game;
  plies: readonly Ply[];
  winsWhite: readonly (number | undefined)[];
  classify?: ClassifyOutput;
  explain?: ExplainOutput;
  accuracy?: AccuracyOutput;
}

export interface Start {
  /** "You beat IndigoEquipment". */
  headline: string;
  /** "By checkmate in 28 moves". */
  detail: string;
  decided?: string;
  well?: WentWell;
  accuracy: { color: Color; value?: number; context?: string }[];
  /** The moments to go through, at most three, as ply indices. */
  moments: number[];
  /** They are finer points: nothing was a mistake for this level. */
  finer: boolean;
  /** Mistakes the moments leave out. */
  rest: number;
  takeaway?: Takeaway;
}

/** The opening screen of a review: result, what decided it, one thing done well, and what to go through. */
export function startOf(d: StartInput, summaries: readonly GameSummary[], level: Level): Start | undefined {
  const { game, plies } = d;
  if (!d.classify || !d.explain || d.winsWhite.some((w) => w === undefined)) return undefined;
  const { moves } = d.classify;
  const g = { game, plies, winsWhite: d.winsWhite as readonly number[], moves, facts: d.explain.facts };
  const me = game.myColor;
  const { plies: moments, finer } = guidedMoments(g);
  const mistakes = moves.filter((m, i) => isError(m.cls) && (!me || plies[i]!.color === me)).length;
  const winner: Color = game.result === '0-1' ? 'b' : 'w';
  return {
    headline: resultHeadline(game),
    detail: resultDetail(game, plies.at(-1)?.moveNumber),
    decided: whatDecided(g),
    well: wentWell(g, me ?? winner),
    accuracy: (['w', 'b'] as const).map((color) => {
      const value = color === 'w' ? d.accuracy?.white : d.accuracy?.black;
      return { color, value, context: accuracyContext(value, levelFor(game, color, level), game.timeClass, color === me) };
    }),
    moments,
    finer,
    rest: finer ? 0 : mistakes - moments.length,
    takeaway: takeawayFrom(g, summaries.filter((s) => s.gameId !== game.id), game.playedAt || Infinity),
  };
}

/** "Go through 3 moments", "See 2 finer points". */
export function startLabel(s: Pick<Start, 'moments' | 'finer'>): string {
  const n = s.moments.length;
  if (s.finer) return n === 1 ? 'See the finer point' : `See ${n} finer points`;
  return n === 1 ? 'Go to the key moment' : `Go through ${n} moments`;
}
