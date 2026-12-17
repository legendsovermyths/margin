import type { AnalysisPass } from '../types';
import { classifyMove, thresholdScaleFor, type Classification } from '../../classify/classify';
import type { EngineOutput } from './engine';
import type { OpeningOutput } from './opening';

export interface ClassifyOutput {
  moves: Classification[];
}

export const classifyPass: AnalysisPass<ClassifyOutput> = {
  id: 'classify',
  label: 'Classification',
  version: 2,
  requires: ['engine', 'opening'],
  cacheKey: ({ services }) => (services.settings.ratingAware ? 'rated' : 'flat'),
  async run(ctx) {
    const rated = ctx.services.settings.ratingAware;
    const scale = {
      w: rated ? thresholdScaleFor(ctx.game.white.rating) : 1,
      b: rated ? thresholdScaleFor(ctx.game.black.rating) : 1,
    };
    const { evals } = ctx.get<EngineOutput>('engine');
    const { inBook } = ctx.get<OpeningOutput>('opening');
    const moves: Classification[] = [];
    ctx.plies.forEach((p, i) => {
      const prevPly = ctx.plies[i - 1];
      const prevCls = moves[i - 1];
      moves.push(
        classifyMove({
          color: p.color,
          uci: p.uci,
          fenBefore: p.fenBefore,
          legalMoveCount: p.legalMoveCount,
          inBook: inBook[i] ?? false,
          isPromotion: p.isPromotion,
          before: evals[i]!,
          after: evals[i + 1]!,
          prev:
            prevPly && prevCls
              ? { uci: prevPly.uci, isCapture: prevPly.isCapture, loss: prevCls.loss, before: evals[i - 1]! }
              : undefined,
          thresholdScale: scale[p.color],
        }),
      );
      if (i % 8 === 0) ctx.progress(i / ctx.plies.length);
    });
    return { moves };
  },
};
