import type { Color, MoveClass } from '../../types';
import { MOVE_CLASSES } from '../../types';
import type { AnalysisPass } from '../types';
import { gameAccuracy, phaseAccuracy } from '../../maths/accuracy';
import { accuracyWinWhite } from '../../maths/winprob';
import { phaseOf, type Phase } from '../../phase/divider';
import type { ClassifyOutput } from './classify';
import type { PhaseOutput } from './phase';
import type { EngineOutput } from './engine';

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
  // 3: exactly Lichess's method, book and forced moves included.
  version: 3,
  requires: ['engine', 'classify', 'phase'],
  async run(ctx) {
    const winsWhite = ctx.get<EngineOutput>('engine').evals.map(accuracyWinWhite);
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const division = ctx.get<PhaseOutput>('phase');
    const movers = ctx.plies.map((p) => p.color);
    const exclude = new Set<number>();
    moves.forEach((m, i) => {
      if (m.cls === 'book' || m.cls === 'forced') exclude.add(i);
    });
    const acc = gameAccuracy({ winsWhite, movers });
    const byPhase = {} as AccuracyOutput['byPhase'];
    for (const ph of ['opening', 'middlegame', 'endgame'] as const) {
      const p = phaseAccuracy({ winsWhite, movers }, (i) => phaseOf(i, division) === ph);
      byPhase[ph] = { w: p.white, b: p.black };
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
