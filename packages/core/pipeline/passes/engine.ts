import type { EngineEval } from '../../types';
import { isDoubtful } from '../../classify/agreement';
import { gradeGame } from '../../classify/judge';
import { doubtLevel } from '../../level/rating';
import { gamePositions } from '../../engine/requests';
import type { AnalysisPass } from '../types';
import type { OpeningOutput } from './opening';

export interface EngineOutput {
  /** Evaluations of positions 0..N (position i is before ply i). */
  evals: EngineEval[];
}

/** Share of the progress bar the quick look takes. */
const QUICK_SHARE = 0.25;

/**
 * Two looks at a game. A quick one evaluates every position, which is enough
 * for the graph and for moves that are plainly fine. Then the positions
 * before and after every doubtful move are searched again, more deeply.
 *
 * A deeper look at one position can put the move on its other side in doubt,
 * so this repeats until no doubtful move rests on a quick search.
 */
export const enginePass: AnalysisPass<EngineOutput> = {
  id: 'engine',
  label: 'Engine',
  // 2: repetitions and the 50-move rule are seen. 3: doubtful moves are searched again. 4: ratings are put on one scale.
  version: 4,
  requires: ['opening'],
  cacheKey: ({ services }) => {
    const { quick, limits, multipv, level } = services.settings;
    return [quick, limits].map((l) => `${l.nodes ?? ''}/${l.depth ?? ''}/${l.movetimeMs ?? ''}`).join('+') + `/mpv${multipv}/${doubtLevel(level)}`;
  },
  async run(ctx) {
    const { inBook } = ctx.get<OpeningOutput>('opening');
    const { quick } = ctx.services.settings;
    const positions = gamePositions(ctx.game.initialFen, ctx.plies, ctx.game.result);
    let done = 0;
    const evals = await ctx.services.evaluate(
      positions,
      () => {
        done++;
        ctx.progress((QUICK_SHARE * done) / positions.length, `${done} / ${positions.length} positions`);
      },
      ctx.signal,
      { limits: quick },
    );

    const deep = new Set<number>();
    let checked = 0;
    let shown = QUICK_SHARE;
    for (;;) {
      // Strict grading has the same doubts as the player's own level, so switching between them needs no new searches.
      const moves = gradeGame({ game: ctx.game, plies: ctx.plies, evals, level: doubtLevel(ctx.services.settings.level), inBook });
      const doubtful = moves.flatMap((c, i) => (isDoubtful(c) ? [i] : []));
      ctx.services.onChecking?.(doubtful);
      const next = new Set(doubtful.flatMap((i) => [i, i + 1]).filter((i) => !deep.has(i)));
      if (!next.size) return { evals };
      const at = [...next].sort((a, b) => a - b);
      at.forEach((i) => deep.add(i));
      const report = () => {
        shown = Math.max(shown, QUICK_SHARE + ((1 - QUICK_SHARE) * checked) / (deep.size + 1));
        ctx.progress(shown, `checking ${checked} / ${deep.size} close positions`);
      };
      report();
      const results = await ctx.services.evaluate(
        at.map((i) => positions[i]!),
        () => {
          checked++;
          report();
        },
        ctx.signal,
        { at },
      );
      at.forEach((i, k) => (evals[i] = results[k]!));
    }
  },
};
