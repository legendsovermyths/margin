import type { EngineEval } from '../../types';
import type { AnalysisPass } from '../types';
import { gamePositions } from '../../engine/requests';

export interface EngineOutput {
  /** Evaluations of positions 0..N (position i is before ply i). */
  evals: EngineEval[];
}

export const enginePass: AnalysisPass<EngineOutput> = {
  id: 'engine',
  label: 'Engine',
  // 2: repetitions and the 50-move rule are seen.
  version: 2,
  requires: [],
  cacheKey: ({ services }) => {
    const l = services.settings.limits;
    return `${l.nodes ?? ''}/${l.depth ?? ''}/${l.movetimeMs ?? ''}/mpv${services.settings.multipv}`;
  },
  async run(ctx) {
    const positions = gamePositions(ctx.game.initialFen, ctx.plies, ctx.game.result);
    let done = 0;
    const evals = await ctx.services.evaluate(
      positions,
      () => {
        done++;
        ctx.progress(done / positions.length, `${done} / ${positions.length} positions`);
      },
      ctx.signal,
    );
    return { evals };
  },
};
