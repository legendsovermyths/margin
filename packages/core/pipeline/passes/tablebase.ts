import type { TablebaseCategory, TablebaseResult } from '../../types';
import { flipCategory, outcomeRank } from '../../chess/outcome';
import { gamePositions } from '../../engine/requests';
import type { AnalysisPass } from '../types';

export interface TablebaseChange {
  ply: number;
  /** Categories from the mover's point of view. */
  before: TablebaseCategory;
  after: TablebaseCategory;
}

export interface TablebaseOutput {
  /** Per position 0..N; undefined = not probed (too many pieces), null = probe failed. */
  probes: (TablebaseResult | null | undefined)[];
  /** Mover's-view categories per ply where both sides of the move were probed. */
  perPly: ({ before: TablebaseCategory; after: TablebaseCategory } | undefined)[];
  changes: TablebaseChange[];
  firstProbed?: number;
}

export const MAX_PROBES = 60;

export function pieceCount(fen: string): number {
  return (fen.split(' ')[0] ?? '').replace(/[^a-zA-Z]/g, '').length;
}

export const tablebasePass: AnalysisPass<TablebaseOutput> = {
  id: 'tablebase',
  label: 'Tablebase',
  version: 2,
  requires: [],
  async run(ctx) {
    const positions = gamePositions(ctx.game.initialFen, ctx.plies, ctx.game.result);
    const fens = positions.map((p) => p.fen);
    const eligible = fens.map((f) => pieceCount(f) <= 7 && (f.split(' ')[2] ?? '-') === '-');
    const probes: TablebaseOutput['probes'] = fens.map(() => undefined);
    const idxs = eligible.map((e, i) => (e ? i : -1)).filter((i) => i >= 0).slice(0, MAX_PROBES);
    for (let k = 0; k < idxs.length; k++) {
      if (ctx.signal.aborted) break;
      const i = idxs[k]!;
      // A game drawn by repetition is a draw, whatever the pieces could still have done.
      probes[i] = positions[i]!.drawn ? { category: 'draw' } : await ctx.services.probeTablebase(fens[i]!);
      ctx.progress((k + 1) / idxs.length, `${k + 1} / ${idxs.length} positions`);
    }
    const perPly: TablebaseOutput['perPly'] = ctx.plies.map((_, i) => {
      const a = probes[i];
      const b = probes[i + 1];
      if (!a || !b) return undefined;
      return { before: a.category, after: flipCategory(b.category) };
    });
    const changes: TablebaseChange[] = [];
    perPly.forEach((pp, ply) => {
      if (!pp) return;
      const rb = outcomeRank(pp.before);
      const ra = outcomeRank(pp.after);
      if (rb >= 0 && ra >= 0 && ra < rb) changes.push({ ply, ...pp });
    });
    return { probes, perPly, changes, firstProbed: idxs[0] };
  },
};
