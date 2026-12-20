import type { AnalysisPass } from '../types';
import { detectOpening, type OpeningResult } from '../../openings/book';
import { INITIAL_FEN, fenKey } from '../../chess/position';

export type OpeningOutput = OpeningResult;

export const openingPass: AnalysisPass<OpeningOutput> = {
  id: 'opening',
  label: 'Opening',
  version: 1,
  requires: [],
  async run(ctx) {
    const standard = fenKey(ctx.game.initialFen) === fenKey(INITIAL_FEN);
    return detectOpening(
      ctx.plies.map((p) => p.fenKeyAfter),
      standard,
    );
  },
};
