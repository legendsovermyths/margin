import type { AnalysisPass } from '../types';
import { buildFacts, type ExplainFacts } from '../../explain/facts';
import { openingAt } from '../../openings/book';
import type { ClassifyOutput } from './classify';
import type { EngineOutput } from './engine';
import type { IdeasOutput } from './ideas';
import type { OpeningOutput } from './opening';
import type { PhaseOutput } from './phase';
import type { TablebaseOutput } from './tablebase';
import type { TacticsOutput } from './tactics';
import type { ThreatCheckOutput } from './threatcheck';
import { detectIdeas, type Idea, type IdeaInput } from '../../ideas/ideas';
import type { MoveClass } from '../../types';
import { isError } from '../../classify/classify';
import { sanOfUci } from '../../chess/position';

export interface ExplainOutput {
  /** Every claim an explanation may make, per ply. The words are composed from these where they are shown (explain/bubble.ts). */
  facts: ExplainFacts[];
}

/** What the better move would have done, for an error; undefined when the best move was played. */
export function bestMoveIdeas(m: Omit<IdeaInput, 'san' | 'replyUci'> & { cls: MoveClass; bestPv?: readonly string[] }): Idea[] | undefined {
  const { cls, bestPv, ...input } = m;
  const best = bestPv?.[0];
  if (!isError(cls) || !best || best === m.uci) return undefined;
  const san = sanOfUci(m.fenBefore, best);
  if (!san) return undefined;
  return detectIdeas({ ...input, uci: best, san, replyUci: bestPv[1] }).filter((x) => x.polarity === 'good');
}

export const explainPass: AnalysisPass<ExplainOutput> = {
  id: 'explain',
  label: 'Explanations',
  version: 5,
  requires: ['engine', 'classify', 'tactics', 'phase', 'opening', 'tablebase', 'ideas', 'threatcheck'],
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const tactics = ctx.get<TacticsOutput>('tactics');
    const { phases } = ctx.get<PhaseOutput>('phase');
    const opening = ctx.get<OpeningOutput>('opening');
    const tb = ctx.get<TablebaseOutput>('tablebase');
    const { ideas } = ctx.get<IdeasOutput>('ideas');
    const { probes } = ctx.get<ThreatCheckOutput>('threatcheck');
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
        bestIdeas: bestMoveIdeas({
          cls: moves[i]!.cls,
          uci: p.uci,
          fenBefore: p.fenBefore,
          color: p.color,
          moveNumber: p.moveNumber,
          phase: phases[i]!,
          ownEarlierUci: ctx.plies.slice(0, i).filter((q) => q.color === p.color).map((q) => q.uci),
          bestPv: evals[i]?.lines[0]?.pvUci,
        }),
        prev: i > 0 ? { fenBefore: ctx.plies[i - 1]!.fenBefore, uci: ctx.plies[i - 1]!.uci, san: ctx.plies[i - 1]!.san } : undefined,
        probe: probes?.[i] ?? undefined,
      }),
    );
    return { facts };
  },
};
