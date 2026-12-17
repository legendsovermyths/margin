import type { Color, MoveClass } from '@shared/types';
import { MOVE_CLASSES } from '@shared/types';
import type { AnalysisPass } from '../types';
import { aggregateAccuracy, gameAccuracy } from '../../maths/accuracy';
import type { Phase } from '../../phase/divider';
import type { ClassifyOutput } from './classify';
import type { PhaseOutput } from './phase';
import type { WinprobOutput } from './winprob';

export type ByColor<T> = { w: T; b: T };

export interface AccuracyOutput {
  perMove: number[];
  white?: number;
  black?: number;
  byPhase: Record<Phase, ByColor<number | undefined>>;
  counts: ByColor<Record<MoveClass, number>>;
  /** Average win% lost per move (0..100) by each side; excludes book/forced moves. */
  avgLoss: ByColor<number | undefined>;
}

const emptyCounts = () => Object.fromEntries(MOVE_CLASSES.map((c) => [c, 0])) as Record<MoveClass, number>;

export const accuracyPass: AnalysisPass<AccuracyOutput> = {
  id: 'accuracy',
  label: 'Accuracy',
  version: 1,
  requires: ['winprob', 'classify', 'phase'],
  async run(ctx) {
    const { winsWhite } = ctx.get<WinprobOutput>('winprob');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const { phases } = ctx.get<PhaseOutput>('phase');
    const movers = ctx.plies.map((p) => p.color);
    const exclude = new Set<number>();
    moves.forEach((m, i) => {
      if (m.cls === 'book' || m.cls === 'forced') exclude.add(i);
    });
    const acc = gameAccuracy({ winsWhite, movers, exclude });
    const pick = (phase: Phase, c: Color) => movers.map((m, i) => (m === c && phases[i] === phase && !exclude.has(i) ? i : -1)).filter((i) => i >= 0);
    const byPhase = {} as AccuracyOutput['byPhase'];
    for (const ph of ['opening', 'middlegame', 'endgame'] as const) {
      byPhase[ph] = { w: aggregateAccuracy(acc.perMove, acc.weights, pick(ph, 'w')), b: aggregateAccuracy(acc.perMove, acc.weights, pick(ph, 'b')) };
    }
    const counts = { w: emptyCounts(), b: emptyCounts() };
    moves.forEach((m, i) => counts[movers[i]!][m.cls]++);
    const avgLoss = (c: Color) => {
      const xs = moves.filter((_, i) => movers[i] === c && !exclude.has(i)).map((m) => m.loss * 100);
      return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined;
    };
    return { perMove: acc.perMove, white: acc.white, black: acc.black, byPhase, counts, avgLoss: { w: avgLoss('w'), b: avgLoss('b') } };
  },
};
