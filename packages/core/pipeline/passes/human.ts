import { levelFor } from '../../level/rating';
import { goodMoves } from '../../level/level';
import type { AnalysisPass } from '../types';
import type { EngineOutput } from './engine';
import type { OpeningOutput } from './opening';

export interface HumanOutput {
  /**
   * Per ply: how likely players of the mover's level are to play each move
   * (UCI → 0..1; moves under 1% are left out unless they matter). Null for
   * book and forced moves, unrated players, or when the model couldn't run.
   */
  moves: (Record<string, number> | null)[];
}

/** Ratings beyond what the model saw enough of. */
const clamp = (r: number) => Math.min(2600, Math.max(600, r));

/** What players of the same rating would have played (Maia-3). */
export const humanPass: AnalysisPass<HumanOutput> = {
  id: 'human',
  label: 'Your level',
  version: 1,
  requires: ['engine', 'opening'],
  cacheKey: ({ services }) => `${services.humanMoves ? 'maia3-5m' : 'none'}/${services.settings.level === 'strict' ? 'auto' : services.settings.level}`,
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { inBook } = ctx.get<OpeningOutput>('opening');
    const { humanMoves, settings } = ctx.services;
    const moves: HumanOutput['moves'] = ctx.plies.map(() => null);
    if (!humanMoves) return { moves };
    // Strict grading still gives awards by what the player's peers find.
    const level = settings.level === 'strict' ? 'auto' : settings.level;
    const asked = ctx.plies.flatMap((p, i) => {
      const self = levelFor(ctx.game, p.color, level);
      const opponent = levelFor(ctx.game, p.color === 'w' ? 'b' : 'w', level) ?? self;
      return self && opponent && !inBook[i] && p.legalMoveCount > 1 ? [{ i, fen: p.fenBefore, self: clamp(self), opponent: clamp(opponent) }] : [];
    });
    if (!asked.length) return { moves };
    const probs = await humanMoves(asked.map(({ fen, self, opponent }) => ({ fen, self, opponent })));
    asked.forEach(({ i }, k) => {
      const p = ctx.plies[i]!;
      const keep = new Set([p.uci, ...goodMoves(evals[i]!, p.color, p.legalMoveCount).moves]);
      const kept = Object.entries(probs[k]!).filter(([u, v]) => v >= 0.01 || keep.has(u));
      moves[i] = Object.fromEntries(kept.map(([u, v]) => [u, Math.round(v * 1e4) / 1e4]));
    });
    return { moves };
  },
};
