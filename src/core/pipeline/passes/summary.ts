import type { Color, GameResult, MoveClass, TimeClass } from '@shared/types';
import type { AnalysisPass } from '../types';
import type { Phase } from '../../phase/divider';
import type { MotifKind } from '../../tactics/motifs';
import { isError } from '../../classify/classify';
import type { AccuracyOutput, ByColor } from './accuracy';
import type { ClassifyOutput } from './classify';
import type { OpeningOutput } from './opening';
import type { PhaseOutput } from './phase';
import type { TacticsOutput } from './tactics';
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
  /** Tactics the opponent could execute after each error, per side that erred. */
  allowedMotifs: ByColor<Partial<Record<MotifKind, number>>>;
  timeTroubleErrors: ByColor<number>;
  fastErrors: ByColor<number>;
  plyCount: number;
}

export const summaryPass: AnalysisPass<GameSummary> = {
  id: 'summary',
  label: 'Summary',
  version: 1,
  requires: ['accuracy', 'opening', 'classify', 'time', 'tactics', 'phase'],
  async run(ctx) {
    const acc = ctx.get<AccuracyOutput>('accuracy');
    const opening = ctx.get<OpeningOutput>('opening');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const time = ctx.get<TimeOutput>('time');
    const tactics = ctx.get<TacticsOutput>('tactics');
    const { phases } = ctx.get<PhaseOutput>('phase');
    const errorsByPhase: GameSummary['errorsByPhase'] = {
      opening: { w: 0, b: 0 },
      middlegame: { w: 0, b: 0 },
      endgame: { w: 0, b: 0 },
    };
    const missedMotifs: GameSummary['missedMotifs'] = { w: {}, b: {} };
    const allowedMotifs: GameSummary['allowedMotifs'] = { w: {}, b: {} };
    ctx.plies.forEach((p, i) => {
      const cls: MoveClass = moves[i]!.cls;
      if (!isError(cls)) return;
      errorsByPhase[phases[i]!][p.color]++;
      for (const m of tactics.missed[i] ?? []) missedMotifs[p.color][m.kind] = (missedMotifs[p.color][m.kind] ?? 0) + 1;
      for (const m of tactics.threats[i] ?? []) allowedMotifs[p.color][m.kind] = (allowedMotifs[p.color][m.kind] ?? 0) + 1;
    });
    const fastErrors = { w: 0, b: 0 };
    for (const e of time.fastErrors) fastErrors[ctx.plies[e.ply]!.color]++;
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
    };
  },
};
