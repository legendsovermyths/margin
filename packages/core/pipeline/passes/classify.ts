import type { AnalysisPass } from '../types';
import { classifyMove, type Classification } from '../../classify/classify';
import { gradingContext } from '../../classify/judge';
import type { EngineOutput } from './engine';
import type { OpeningOutput } from './opening';
import type { TablebaseOutput } from './tablebase';

export interface ClassifyOutput {
  moves: Classification[];
}

export const classifyPass: AnalysisPass<ClassifyOutput> = {
  id: 'classify',
  label: 'Classification',
  // 5: the tablebase decides, draws are seen, and Brilliant and Miss need more.
  version: 5,
  requires: ['engine', 'opening', 'tablebase'],
  cacheKey: ({ services }) => (services.settings.ratingAware ? 'rated' : 'flat'),
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { inBook } = ctx.get<OpeningOutput>('opening');
    const tablebase = ctx.get<TablebaseOutput>('tablebase');
    const moves: Classification[] = [];
    ctx.plies.forEach((p, i) => {
      moves.push(
        classifyMove({
          ...gradingContext({ game: ctx.game, plies: ctx.plies, evals, moves, ratingAware: ctx.services.settings.ratingAware }, i),
          uci: p.uci,
          inBook: inBook[i] ?? false,
          isPromotion: p.isPromotion,
          after: evals[i + 1]!,
          tablebase: tablebase.perPly[i],
        }),
      );
      if (i % 8 === 0) ctx.progress(i / ctx.plies.length);
    });
    return { moves };
  },
};
