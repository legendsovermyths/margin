import type { GameSummary } from '@margin/core/pipeline/passes';
import type { Phase } from '@margin/core/phase/divider';

export interface YouStats {
  /** Your reviewed games, oldest first: when, and your accuracy. */
  trend: { at: number; accuracy: number }[];
  /** Average accuracy over your last `window` reviewed games, and over the `window` before them. */
  recent?: number;
  before?: number;
  window: number;
  /** Where your mistakes, blunders and misses came in your last `window * 2` games, when one phase clearly leads. */
  errorPhase?: { phase: Phase; count: number; total: number };
  reviewed: number;
}

const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);

/** Facts about your own play from your reviewed games' summaries; only games where it's known which side you played count. */
export function youStats(summaries: readonly GameSummary[], window = 10): YouStats {
  const mine = summaries
    .filter((s) => s.myColor && s.accuracy[s.myColor] !== undefined)
    .sort((a, b) => a.playedAt - b.playedAt);
  const trend = mine.map((s) => ({ at: s.playedAt, accuracy: s.accuracy[s.myColor!]! }));
  const acc = trend.map((t) => t.accuracy);
  const recent = avg(acc.slice(-window));
  const before = acc.length > window ? avg(acc.slice(-2 * window, -window)) : undefined;

  const last = mine.slice(-2 * window);
  const byPhase = PHASES.map((phase) => ({ phase, count: last.reduce((n, s) => n + (s.errorsByPhase[phase]?.[s.myColor!] ?? 0), 0) }));
  const total = byPhase.reduce((n, p) => n + p.count, 0);
  const top = [...byPhase].sort((a, b) => b.count - a.count)[0]!;
  // Only say it when it's a real pattern: enough errors, and most of them in one phase.
  const errorPhase = total >= 6 && top.count / total >= 0.5 ? { ...top, total } : undefined;

  return { trend, recent, before, window, errorPhase, reviewed: mine.length };
}
