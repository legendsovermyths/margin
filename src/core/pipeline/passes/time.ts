import type { Color, MoveClass } from '@shared/types';
import type { AnalysisPass } from '../types';
import type { Phase } from '../../phase/divider';
import { isError } from '../../classify/classify';
import type { ClassifyOutput } from './classify';
import type { PhaseOutput } from './phase';
import type { ByColor } from './accuracy';

export interface ThinkEntry {
  ply: number;
  ms: number;
  cls: MoveClass;
  /** The position had one clearly best move (gap to the second line ≥ 10 win%). */
  critical: boolean;
}

export interface TimeOutput {
  hasClocks: boolean;
  spentMs: (number | undefined)[];
  /** Mover's clock just before the move. */
  clockBeforeMs: (number | undefined)[];
  clockAfterMs: (number | undefined)[];
  totals: ByColor<{ usedMs: number; moves: number; avgMs?: number }>;
  longestThinks: ThinkEntry[];
  fastErrors: ThinkEntry[];
  /** Errors made with plenty of time on a critical position. */
  slowCriticalHits: number;
  troubleThresholdMs: number;
  timeTrouble: ByColor<{ fromPly?: number; moves: number; errors: number }>;
  avgByPhase: Record<Phase, ByColor<number | undefined>>;
}

export const FAST_MS = 2000;

export const timePass: AnalysisPass<TimeOutput> = {
  id: 'time',
  label: 'Time',
  version: 1,
  requires: ['classify', 'phase'],
  async run(ctx) {
    const { moves } = ctx.get<ClassifyOutput>('classify');
    const { phases } = ctx.get<PhaseOutput>('phase');
    const tc = ctx.game.timeControl;
    const spent = ctx.plies.map((p) => p.timeSpentMs);
    const hasClocks = ctx.plies.some((p) => p.clockMs !== undefined) && !tc.dailySec;
    const base = tc.baseSec * 1000;
    const lastClock: Record<Color, number | undefined> = { w: base || undefined, b: base || undefined };
    const clockBeforeMs = ctx.plies.map((p) => {
      const before = lastClock[p.color];
      if (p.clockMs !== undefined) lastClock[p.color] = p.clockMs;
      return before;
    });
    const troubleThresholdMs = Math.max(10_000, base * 0.1);
    const totals = { w: { usedMs: 0, moves: 0 } as TimeOutput['totals']['w'], b: { usedMs: 0, moves: 0 } as TimeOutput['totals']['b'] };
    const timeTrouble: TimeOutput['timeTrouble'] = { w: { moves: 0, errors: 0 }, b: { moves: 0, errors: 0 } };
    const phaseSums: Record<Phase, ByColor<number[]>> = {
      opening: { w: [], b: [] },
      middlegame: { w: [], b: [] },
      endgame: { w: [], b: [] },
    };
    const entries: ThinkEntry[] = [];
    ctx.plies.forEach((p, i) => {
      const ms = spent[i];
      const cls = moves[i]!;
      const critical = cls.secondWin !== undefined && cls.bestWin - cls.secondWin >= 10;
      if (ms !== undefined) {
        totals[p.color].usedMs += ms;
        totals[p.color].moves++;
        phaseSums[phases[i]!][p.color].push(ms);
        entries.push({ ply: i, ms, cls: cls.cls, critical });
      }
      const cb = clockBeforeMs[i];
      if (hasClocks && cb !== undefined && cb < troubleThresholdMs) {
        const t = timeTrouble[p.color];
        if (t.fromPly === undefined) t.fromPly = i;
        t.moves++;
        if (isError(cls.cls)) t.errors++;
      }
    });
    for (const c of ['w', 'b'] as const) totals[c].avgMs = totals[c].moves ? totals[c].usedMs / totals[c].moves : undefined;
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);
    const avgByPhase = {} as TimeOutput['avgByPhase'];
    for (const ph of ['opening', 'middlegame', 'endgame'] as const) avgByPhase[ph] = { w: avg(phaseSums[ph].w), b: avg(phaseSums[ph].b) };
    const longestThinks = [...entries].sort((a, b) => b.ms - a.ms).slice(0, 6);
    const fastErrors = entries.filter((e) => e.ms < FAST_MS && (e.cls === 'mistake' || e.cls === 'blunder' || e.cls === 'miss'));
    const slowCriticalHits = entries.filter((e) => e.critical && e.ms >= 10_000 && !isError(e.cls)).length;
    return {
      hasClocks,
      spentMs: spent,
      clockBeforeMs,
      clockAfterMs: ctx.plies.map((p) => p.clockMs),
      totals,
      longestThinks,
      fastErrors,
      slowCriticalHits,
      troubleThresholdMs,
      timeTrouble,
      avgByPhase,
    };
  },
};
