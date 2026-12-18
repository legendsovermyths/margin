import type { AnalysisPass } from '../types';
import { buildFacts, type ExplainFacts } from '../../explain/facts';
import { templateExplanation } from '../../explain/templates';
import { openingAt } from '../../openings/book';
import type { ClassifyOutput } from './classify';
import type { EngineOutput } from './engine';
import type { IdeasOutput } from './ideas';
import type { OpeningOutput } from './opening';
import type { PhaseOutput } from './phase';
import type { TablebaseOutput } from './tablebase';
import type { TacticsOutput } from './tactics';

export interface ExplainOutput {
  facts: ExplainFacts[];
  /** Deterministic template text per ply. */
  text: string[];
}

export const explainPass: AnalysisPass<ExplainOutput> = {
  id: 'explain',
  label: 'Explanations',
  version: 3,
  requires: ['engine', 'classify', 'tactics', 'phase', 'opening', 'tablebase', 'ideas'],
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const tactics = ctx.get<TacticsOutput>('tactics');
    const { phases } = ctx.get<PhaseOutput>('phase');
    const opening = ctx.get<OpeningOutput>('opening');
    const tb = ctx.get<TablebaseOutput>('tablebase');
    const { ideas } = ctx.get<IdeasOutput>('ideas');
    const facts = ctx.plies.map((p, i) =>
      buildFacts({
        ply: i,
        moveNumber: p.moveNumber,
        color: p.color,
        san: p.san,
        uci: p.uci,
        fenBefore: p.fenBefore,
        fenAfter: p.fenAfter,
        before: evals[i]!,
        after: evals[i + 1]!,
        classification: moves[i]!,
        motifsPlayed: tactics.played[i] ?? [],
        motifsMissed: tactics.missed[i] ?? [],
        threats: tactics.threats[i] ?? [],
        phase: phases[i]!,
        openingName: opening.inBook[i] ? (openingAt(p.fenKeyAfter)?.name ?? opening.opening?.name) : undefined,
        prevSan: ctx.plies[i - 1]?.san,
        tablebase: tb.perPly[i],
        ideas: ideas[i] ?? [],
      }),
    );
    return { facts, text: facts.map(templateExplanation) };
  },
};
