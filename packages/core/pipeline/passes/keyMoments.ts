import type { Color, MoveClass } from '../../types';
import type { AnalysisPass } from '../types';
import type { ClassifyOutput } from './classify';
import type { TablebaseOutput } from './tablebase';
import type { WinprobOutput } from './winprob';

export type MomentKind = 'brilliant' | 'missed-win' | 'blunder' | 'mistake' | 'turning-point' | 'only-move' | 'tablebase' | 'critical';

export interface KeyMoment {
  ply: number;
  kind: MomentKind;
  color: Color;
  cls: MoveClass;
  /** Win% points involved (mover's view). */
  magnitude: number;
}

const PRIORITY: Record<MomentKind, number> = {
  brilliant: 7,
  'missed-win': 6,
  blunder: 5,
  'turning-point': 4,
  // A mistake is a moment too: a game can slide from equal to lost without one move crossing 50%.
  mistake: 3.5,
  'only-move': 3,
  tablebase: 2,
  critical: 1,
};

export const MAX_MOMENTS = 8;

export interface KeyMomentsOutput {
  moments: KeyMoment[];
}

export const keyMomentsPass: AnalysisPass<KeyMomentsOutput> = {
  id: 'keyMoments',
  label: 'Key moments',
  version: 5,
  requires: ['winprob', 'classify', 'tablebase'],
  async run(ctx) {
    const { winsWhite } = ctx.get<WinprobOutput>('winprob');
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const tb = ctx.get<TablebaseOutput>('tablebase');
    const candidates: KeyMoment[] = [];
    ctx.plies.forEach((p, i) => {
      const m = moves[i]!;
      const add = (kind: MomentKind, magnitude: number) => candidates.push({ ply: i, kind, color: p.color, cls: m.cls, magnitude });
      if (m.cls === 'brilliant') add('brilliant', 30);
      if (m.cls === 'miss' || (m.bestWin >= 80 && m.afterWin < 60)) add('missed-win', m.bestWin - m.afterWin);
      if (m.cls === 'blunder') add('blunder', m.loss * 100);
      if (m.cls === 'mistake') add('mistake', m.loss * 100);
      const w0 = winsWhite[i]!;
      const w1 = winsWhite[i + 1]!;
      if ((w0 - 50) * (w1 - 50) < 0 && Math.abs(w1 - w0) >= 15) add('turning-point', Math.abs(w1 - w0));
      if (m.cls === 'great') add('only-move', m.secondWin !== undefined ? m.bestWin - m.secondWin : 10);
      // Recapturing is forced in practice, so it isn't a "critical" decision.
      const recapture = ctx.plies[i - 1]?.uci.slice(2, 4) === p.uci.slice(2, 4);
      if (m.secondWin !== undefined && m.bestWin - m.secondWin >= 15 && m.cls !== 'forced' && m.cls !== 'book' && !recapture)
        add('critical', (m.bestWin - m.secondWin) / 2);
    });
    for (const c of tb.changes) {
      const m = moves[c.ply]!;
      candidates.push({ ply: c.ply, kind: 'tablebase', color: ctx.plies[c.ply]!.color, cls: m.cls, magnitude: 25 });
    }
    // One moment per ply (highest priority), then the strongest, at least 2 plies apart.
    const byPly = new Map<number, KeyMoment>();
    for (const c of candidates) {
      const cur = byPly.get(c.ply);
      if (!cur || PRIORITY[c.kind] > PRIORITY[cur.kind]) byPly.set(c.ply, c);
    }
    const score = (k: KeyMoment) => PRIORITY[k.kind] * 10 + k.magnitude;
    const chosen: KeyMoment[] = [];
    for (const k of [...byPly.values()].sort((a, b) => score(b) - score(a))) {
      if (chosen.length >= MAX_MOMENTS) break;
      if (chosen.some((c) => Math.abs(c.ply - k.ply) <= 1)) continue;
      chosen.push(k);
    }
    return { moments: chosen.sort((a, b) => a.ply - b.ply) };
  },
};
