import type { EngineEval } from '@shared/types';
import type { AnalysisPass } from '../types';
import { fenKey } from '../../chess/position';

export interface EngineOutput {
  /** Evaluations of positions 0..N (position i is before ply i). */
  evals: EngineEval[];
}

export const enginePass: AnalysisPass<EngineOutput> = {
  id: 'engine',
  label: 'Engine',
  version: 1,
  requires: [],
  cacheKey: ({ services }) => {
    const l = services.settings.limits;
    return `${l.nodes ?? ''}/${l.depth ?? ''}/${l.movetimeMs ?? ''}/mpv${services.settings.multipv}`;
  },
  async run(ctx) {
    const fens = [ctx.game.initialFen, ...ctx.plies.map((p) => p.fenAfter)];
    const positions = fens.map((fen) => ({ fen, fenKey: fenKey(fen) }));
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
