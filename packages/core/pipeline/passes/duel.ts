import type { EngineEval } from '../../types';
import { needsDuel } from '../../classify/agreement';
import { gradeGame } from '../../classify/judge';
import { doubtLevel } from '../../level/rating';
import { duelPosition, gamePositions, type EvalPosition } from '../../engine/requests';
import type { AnalysisPass } from '../types';
import type { EngineOutput } from './engine';
import type { OpeningOutput } from './opening';
import type { TablebaseOutput } from './tablebase';

export interface DuelOutput {
  /** Per ply: the best move and the one played, searched against each other; null where the verdict wasn't in doubt. */
  duels: (EngineEval | null)[];
}

/** Moves kept per line; the duel only decides a grade. */
const KEEP_PLIES = 10;

/**
 * A second opinion on every move that is, or nearly is, an error. The engine
 * searches just two moves from the same position, the best one and the one
 * played. That is a different search from the review's own, which compares
 * two separate positions, so when both call a move an error it rarely isn't.
 */
export const duelPass: AnalysisPass<DuelOutput> = {
  id: 'duel',
  label: 'Second opinion',
  // 2: also for a move that brings a mate closer.
  version: 2,
  requires: ['engine', 'opening', 'tablebase'],
  cacheKey: ({ services }) => `${services.settings.duel.nodes ?? ''}/${doubtLevel(services.settings.level)}`,
  async run(ctx) {
    const { evals } = ctx.get<EngineOutput>('engine');
    const { inBook } = ctx.get<OpeningOutput>('opening');
    const { perPly } = ctx.get<TablebaseOutput>('tablebase');
    const positions = gamePositions(ctx.game.initialFen, ctx.plies, ctx.game.result);
    const moves = gradeGame({ game: ctx.game, plies: ctx.plies, evals, level: doubtLevel(ctx.services.settings.level), inBook, tablebase: perPly });
    const wanted: { ply: number; position: EvalPosition }[] = [];
    ctx.plies.forEach((p, ply) => {
      const best = evals[ply]!.lines[0]?.pvUci[0];
      if (best && needsDuel(moves[ply]!, evals[ply + 1]!)) wanted.push({ ply, position: duelPosition(positions[ply]!, best, p.uci) });
    });
    ctx.services.onChecking?.(wanted.map((w) => w.ply));
    const duels: DuelOutput['duels'] = ctx.plies.map(() => null);
    if (!wanted.length) return { duels };
    let done = 0;
    const results = await ctx.services.evaluate(
      wanted.map((w) => w.position),
      () => ctx.progress(++done / wanted.length, `${done} / ${wanted.length} moves`),
      ctx.signal,
      { extra: true, limits: ctx.services.settings.duel },
    );
    wanted.forEach(({ ply }, k) => {
      const e = results[k]!;
      duels[ply] = { ...e, lines: e.lines.slice(0, 2).map((l) => ({ ...l, pvUci: l.pvUci.slice(0, KEEP_PLIES) })) };
    });
    return { duels };
  },
};
