import type { AnalysisPass } from '../types';
import { buildFacts, type ExplainFacts } from '../../explain/facts';
import { openingAt } from '../../openings/book';
import type { ClassifyOutput } from './classify';
import type { DuelOutput } from './duel';
import type { EngineOutput } from './engine';
import type { IdeasOutput } from './ideas';
import type { OpeningOutput } from './opening';
import type { PhaseOutput } from './phase';
import type { TablebaseOutput } from './tablebase';
import type { TacticsOutput } from './tactics';
import type { ThreatCheckOutput } from './threatcheck';
import type { VerifyOutput } from './verify';
import { detectIdeas, type Idea, type IdeaInput } from '../../ideas/ideas';
import { sanOfUci } from '../../chess/position';

export interface ExplainOutput {
  /** Every claim an explanation may make, per ply. The words are composed from these where they are shown (explain/bubble.ts). */
  facts: ExplainFacts[];
}

/** What the better move would have done; undefined when the best move was played. */
export function bestMoveIdeas(m: Omit<IdeaInput, 'san' | 'replyUci'> & { bestPv?: readonly string[] }): Idea[] | undefined {
  const { bestPv, ...input } = m;
  const best = bestPv?.[0];
  if (!best || best === m.uci) return undefined;
  const san = sanOfUci(m.fenBefore, best);
  if (!san) return undefined;
  return detectIdeas({ ...input, uci: best, san, replyUci: bestPv[1] }).filter((x) => x.polarity !== 'bad' && x.kind !== 'all-protected');
}

export const explainPass: AnalysisPass<ExplainOutput> = {
  id: 'explain',
  label: 'Explanations',
  // 6: a material claim holds in every search of the move. 7: what a quiet mistake changes further on. 8: the better move avoids the mate. 9: likelihoods and exchanges in plainer words. 10: a mate that comes sooner.
  // 11: what separates the move from the better one (contrast.ts), two-move tactics, and nothing said when there is nothing to say.
  version: 11,
  requires: ['engine', 'classify', 'tactics', 'phase', 'opening', 'tablebase', 'ideas', 'threatcheck', 'verify', 'duel'],
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const tactics = ctx.get<TacticsOutput>('tactics');
    const { phases } = ctx.get<PhaseOutput>('phase');
    const opening = ctx.get<OpeningOutput>('opening');
    const tb = ctx.get<TablebaseOutput>('tablebase');
    const { ideas } = ctx.get<IdeasOutput>('ideas');
    const { probes } = ctx.get<ThreatCheckOutput>('threatcheck');
    const { duels } = ctx.get<DuelOutput>('duel');
    const verify = ctx.get<VerifyOutput>('verify');
    const linesFor = (i: number) => {
      const best = evals[i]?.lines[0]?.pvUci[0];
      const uci = ctx.plies[i]!.uci;
      const duel = (u: string | undefined) => duels[i]?.lines.find((l) => l.pvUci[0] === u)?.pvUci;
      const reply = evals[i + 1]?.lines[0]?.pvUci[0];
      const after = duel(uci)?.slice(1);
      return {
        bestLines: [duel(best), verify.best[i]].filter((l): l is string[] => !!l),
        // The duel's line counts when it meets the move with the same reply.
        replyLines: [after?.[0] === reply ? after : undefined, verify.reply[i]].filter((l): l is string[] => !!l),
      };
    };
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
        bestIdeas: opening.inBook[i] ? undefined : bestMoveIdeas({
          uci: p.uci,
          fenBefore: p.fenBefore,
          color: p.color,
          moveNumber: p.moveNumber,
          phase: phases[i]!,
          ownEarlierUci: ctx.plies.slice(0, i).filter((q) => q.color === p.color).map((q) => q.uci),
          bestPv: evals[i]?.lines[0]?.pvUci,
          prev: i > 0 ? { uci: ctx.plies[i - 1]!.uci, isCapture: ctx.plies[i - 1]!.isCapture } : undefined,
        }),
        prev: i > 0 ? { fenBefore: ctx.plies[i - 1]!.fenBefore, uci: ctx.plies[i - 1]!.uci, san: ctx.plies[i - 1]!.san } : undefined,
        probe: probes?.[i] ?? undefined,
        ...linesFor(i),
      }),
    );
    return { facts };
  },
};
