import type { AnalysisPass } from '../types';
import type { Classification } from '../../classify/classify';
import { gradeGame } from '../../classify/judge';
import type { DuelOutput } from './duel';
import type { EngineOutput } from './engine';
import type { HumanOutput } from './human';
import type { OpeningOutput } from './opening';
import type { TablebaseOutput } from './tablebase';

export interface ClassifyOutput {
  moves: Classification[];
}

export const classifyPass: AnalysisPass<ClassifyOutput> = {
  id: 'classify',
  label: 'Classification',
  // 5: the tablebase decides, draws are seen, and Brilliant and Miss need more. 6: an error needs two searches to agree.
  // 7: judged by what players at the same level do. 8: only legal captures count as a sacrifice, bringing a mate closer
  // is a mistake, and an error counts when most would have played something far better.
  // 9: a costly move is at least an inaccuracy at every level.
  version: 9,
  requires: ['engine', 'opening', 'tablebase', 'duel', 'human'],
  cacheKey: ({ services }) => String(services.settings.level),
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { inBook } = ctx.get<OpeningOutput>('opening');
    const { perPly } = ctx.get<TablebaseOutput>('tablebase');
    const { moves: human } = ctx.get<HumanOutput>('human');
    const { duels } = ctx.get<DuelOutput>('duel');
    return { moves: gradeGame({ game: ctx.game, plies: ctx.plies, evals, level: ctx.services.settings.level, human, inBook, tablebase: perPly, duels }) };
  },
};
