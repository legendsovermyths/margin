import type { Color, GameResult, MoveClass, Ply, TimeClass } from '../../types';
import type { AnalysisPass } from '../types';
import type { Phase } from '../../phase/divider';
import type { MotifKind } from '../../tactics/motifs';
import { isError } from '../../classify/classify';
import { tipFor, type TipId } from '../../explain/tips';
import { pointsLost } from '../../classify/agreement';
import { playFacts, type PlayFacts } from '../../play/play';
import type { WinprobOutput } from './winprob';
import type { AccuracyOutput, ByColor } from './accuracy';
import { classifyPass, type ClassifyOutput } from './classify';
import type { ExplainOutput } from './explain';
import type { OpeningOutput } from './opening';
import type { PhaseOutput } from './phase';
import { tacticsPass, type TacticsOutput } from './tactics';
import type { TimeOutput } from './time';

/**
 * Per-game facts materialised for cross-game queries (the M5 insights
 * dashboard reads only this table, never re-scanning plies).
 */
export interface GameSummary {
  gameId: string;
  playedAt: number;
  timeClass: TimeClass;
  result: GameResult;
  myColor?: Color;
  accuracy: ByColor<number | undefined>;
  accuracyByPhase: AccuracyOutput['byPhase'];
  counts: AccuracyOutput['counts'];
  eco?: string;
  opening?: string;
  /** Move number at which the game left the opening book (first non-book move). */
  leftBookAtPly: number;
  errorsByPhase: Record<Phase, ByColor<number>>;
  /** Missed tactic motifs by kind, per side (from the engine's best move at each error). */
  missedMotifs: ByColor<Partial<Record<MotifKind, number>>>;
  /** Tactic motifs each side carried out. */
  foundMotifs?: ByColor<Partial<Record<MotifKind, number>>>;
  /** Tactics the opponent could execute after each error, per side that erred. */
  allowedMotifs: ByColor<Partial<Record<MotifKind, number>>>;
  timeTroubleErrors: ByColor<number>;
  fastErrors: ByColor<number>;
  plyCount: number;
  /** Every error and finer point, with the habit that would have caught it (none when there is no clear one). */
  slips: Slip[];
  /** Finer points, habits to build and good finds, per side. */
  groups: ByColor<{ finer: number; habit: number; credit: number }>;
  /** How the game was played, in numbers to compare. Reviews from before it have it added from what they stored (app/journey/backfill.ts). */
  play?: PlayFacts;
  /** The rules that graded it (`GRADED`). Missing on reviews from before this was kept. */
  graded?: string;
}

/** Today's rules for errors and tactics. Counts made by different rules can't be compared. */
export const GRADED = `${classifyPass.version}.${tacticsPass.version}`;

/** Whether these reviews were all graded by the same rules, so that more errors means more errors. */
export const gradedAlike = (xs: readonly Pick<GameSummary, 'graded'>[]): boolean => new Set(xs.map((x) => x.graded)).size <= 1;

export interface Slip {
  ply: number;
  color: Color;
  tip?: TipId;
  /** Win% points it cost. */
  lost: number;
  phase: Phase;
  /** A finer point, not a mistake. */
  finer?: true;
}

/** What each side played, by kind. */
export function foundMotifs(played: TacticsOutput['played'], plies: readonly Pick<Ply, 'color'>[]): ByColor<Partial<Record<MotifKind, number>>> {
  const out: ByColor<Partial<Record<MotifKind, number>>> = { w: {}, b: {} };
  plies.forEach((p, i) => {
    for (const m of played[i] ?? []) out[p.color][m.kind] = (out[p.color][m.kind] ?? 0) + 1;
  });
  return out;
}

export const summaryPass: AnalysisPass<GameSummary> = {
  id: 'summary',
  label: 'Summary',
  // 4: the habit behind each error.
  version: 4,
  requires: ['accuracy', 'opening', 'classify', 'time', 'tactics', 'phase', 'explain', 'winprob'],
  async run(ctx) {
    const acc = ctx.get<AccuracyOutput>('accuracy');
    const opening = ctx.get<OpeningOutput>('opening');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const time = ctx.get<TimeOutput>('time');
    const tactics = ctx.get<TacticsOutput>('tactics');
    const { phases } = ctx.get<PhaseOutput>('phase');
    const { facts } = ctx.get<ExplainOutput>('explain');
    const slips: Slip[] = [];
    const none = () => ({ finer: 0, habit: 0, credit: 0 });
    const groups = { w: none(), b: none() };
    const errorsByPhase: GameSummary['errorsByPhase'] = {
      opening: { w: 0, b: 0 },
      middlegame: { w: 0, b: 0 },
      endgame: { w: 0, b: 0 },
    };
    const missedMotifs: GameSummary['missedMotifs'] = { w: {}, b: {} };
    const allowedMotifs: GameSummary['allowedMotifs'] = { w: {}, b: {} };
    ctx.plies.forEach((p, i) => {
      const cls: MoveClass = moves[i]!.cls;
      const { group } = moves[i]!;
      if (group && group !== 'work') groups[p.color][group]++;
      const slip = (finer: boolean) => {
        const tip = facts[i] && tipFor(facts[i]!, finer);
        slips.push({ ply: i, color: p.color, ...(tip ? { tip } : {}), lost: Math.round(pointsLost(moves[i]!)), phase: phases[i]!, ...(finer ? { finer: true } : {}) });
      };
      if (group === 'finer') slip(true);
      if (!isError(cls)) return;
      errorsByPhase[phases[i]!][p.color]++;
      slip(false);
      for (const m of tactics.missed[i] ?? []) missedMotifs[p.color][m.kind] = (missedMotifs[p.color][m.kind] ?? 0) + 1;
      for (const m of tactics.threats[i] ?? []) allowedMotifs[p.color][m.kind] = (allowedMotifs[p.color][m.kind] ?? 0) + 1;
    });
    const fastErrors = { w: 0, b: 0 };
    for (const e of time.fastErrors) fastErrors[ctx.plies[e.ply]!.color]++;
    const play = playFacts(ctx.plies, ctx.get<WinprobOutput>('winprob').winsWhite);
    return {
      gameId: ctx.game.id,
      playedAt: ctx.game.playedAt,
      timeClass: ctx.game.timeClass,
      result: ctx.game.result,
      myColor: ctx.game.myColor,
      accuracy: { w: acc.white, b: acc.black },
      accuracyByPhase: acc.byPhase,
      counts: acc.counts,
      eco: opening.opening?.eco,
      opening: opening.opening?.name,
      leftBookAtPly: opening.lastBookPly + 1,
      errorsByPhase,
      missedMotifs,
      allowedMotifs,
      timeTroubleErrors: { w: time.timeTrouble.w.errors, b: time.timeTrouble.b.errors },
      fastErrors,
      plyCount: ctx.plies.length,
      slips,
      groups,
      foundMotifs: foundMotifs(tactics.played, ctx.plies),
      ...(play ? { play } : {}),
      graded: GRADED,
    };
  },
};
