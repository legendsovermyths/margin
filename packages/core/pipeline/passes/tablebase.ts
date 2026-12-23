import type { TablebaseCategory, TablebaseResult } from '../../types';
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

const INVERT: Record<TablebaseCategory, TablebaseCategory> = {
  win: 'loss',
  'cursed-win': 'blessed-loss',
  'maybe-win': 'maybe-loss',
  draw: 'draw',
  unknown: 'unknown',
  'maybe-loss': 'maybe-win',
  'blessed-loss': 'cursed-win',
  loss: 'win',
};

/** The same result from the other side's point of view. */
export const invertCategory = (c: TablebaseCategory): TablebaseCategory => INVERT[c];

/** Practical outcome rank: 2 win, 1 draw (incl. 50-move-rule results), 0 loss, −1 unknown. */
export function outcomeRank(c: TablebaseCategory): number {
  if (c === 'win') return 2;
  if (c === 'draw' || c === 'cursed-win' || c === 'blessed-loss') return 1;
  if (c === 'loss') return 0;
  return -1;
}

export const tablebasePass: AnalysisPass<TablebaseOutput> = {
  id: 'tablebase',
  label: 'Tablebase',
  version: 1,
  requires: [],
  async run(ctx) {
    const fens = [ctx.game.initialFen, ...ctx.plies.map((p) => p.fenAfter)];
    const eligible = fens.map((f) => pieceCount(f) <= 7 && (f.split(' ')[2] ?? '-') === '-');
    const probes: TablebaseOutput['probes'] = fens.map(() => undefined);
    const idxs = eligible.map((e, i) => (e ? i : -1)).filter((i) => i >= 0).slice(0, MAX_PROBES);
    for (let k = 0; k < idxs.length; k++) {
      if (ctx.signal.aborted) break;
      const i = idxs[k]!;
      probes[i] = await ctx.services.probeTablebase(fens[i]!);
      ctx.progress((k + 1) / idxs.length, `${k + 1} / ${idxs.length} positions`);
    }
    const perPly: TablebaseOutput['perPly'] = ctx.plies.map((_, i) => {
      const a = probes[i];
      const b = probes[i + 1];
      if (!a || !b) return undefined;
      return { before: a.category, after: INVERT[b.category] };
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
