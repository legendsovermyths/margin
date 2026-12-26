import type { AnalysisPass } from '../types';
import { detectIdeas, type Idea } from '../../ideas/ideas';
import type { EngineOutput } from './engine';
import type { PhaseOutput } from './phase';

export interface IdeasOutput {
  /** Everyday ideas per ply (development, castling, centre pawns…), from the board. */
  ideas: Idea[][];
}

export const ideasPass: AnalysisPass<IdeasOutput> = {
  id: 'ideas',
  label: 'Ideas',
  // 2: what quieter moves do. 3: a pinned piece can't take.
  version: 3,
  requires: ['engine', 'phase'],
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { phases } = ctx.get<PhaseOutput>('phase');
    const ideas = ctx.plies.map((p, i) =>
      detectIdeas({
        fenBefore: p.fenBefore,
        uci: p.uci,
        san: p.san,
        color: p.color,
        moveNumber: p.moveNumber,
        phase: phases[i]!,
        ownEarlierUci: ctx.plies.slice(0, i).filter((q) => q.color === p.color).map((q) => q.uci),
        prev: i > 0 ? { uci: ctx.plies[i - 1]!.uci, isCapture: ctx.plies[i - 1]!.isCapture } : undefined,
        replyUci: evals[i + 1]?.lines[0]?.pvUci[0],
      }),
    );
    return { ideas };
  },
};
