import type { AnalysisPass } from '../types';
import type { Classification } from '../../classify/classify';
import { gradeGame } from '../../classify/judge';
import type { DuelOutput } from './duel';
import type { EngineOutput } from './engine';
import type { OpeningOutput } from './opening';
import type { TablebaseOutput } from './tablebase';

export interface ClassifyOutput {
  moves: Classification[];
}

export const classifyPass: AnalysisPass<ClassifyOutput> = {
  id: 'classify',
  label: 'Classification',
  // 5: the tablebase decides, draws are seen, and Brilliant and Miss need more. 6: an error needs two searches to agree.
  version: 6,
  requires: ['engine', 'opening', 'tablebase', 'duel'],
  cacheKey: ({ services }) => (services.settings.ratingAware ? 'rated' : 'flat'),
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { inBook } = ctx.get<OpeningOutput>('opening');
    const { perPly } = ctx.get<TablebaseOutput>('tablebase');
    const { duels } = ctx.get<DuelOutput>('duel');
    return { moves: gradeGame({ game: ctx.game, plies: ctx.plies, evals, ratingAware: ctx.services.settings.ratingAware, inBook, tablebase: perPly, duels }) };
  },
};
