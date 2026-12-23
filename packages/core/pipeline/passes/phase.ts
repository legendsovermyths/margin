import type { AnalysisPass } from '../types';
import { dividePhases, phaseOf, type Phase, type PhaseDivision } from '../../phase/divider';

export interface PhaseOutput extends PhaseDivision {
  /** Phase of each ply (by the position before the move). */
  phases: Phase[];
}

export const phasePass: AnalysisPass<PhaseOutput> = {
  id: 'phase',
  label: 'Phases',
  // 2: the middlegame starts where Lichess says it does.
  version: 2,
  requires: [],
  async run(ctx) {
    const fens = [ctx.game.initialFen, ...ctx.plies.map((p) => p.fenAfter)];
    const d = dividePhases(fens);
    return { ...d, phases: ctx.plies.map((_, i) => phaseOf(i, d)) };
  },
};
