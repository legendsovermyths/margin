import type { Color, Game, TimeControl } from '@margin/core/types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(ms: number, withYear = false): string {
  if (!ms) return '–';
  const d = new Date(ms);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return withYear || d.getFullYear() !== new Date().getFullYear() ? `${base} ${d.getFullYear()}` : base;
}

/** Clock time: 1:02:03, 4:05, 0:09.4 under ten seconds. */
export function formatClock(ms: number | undefined): string {
  if (ms === undefined) return '–';
  const neg = ms < 0;
  const t = Math.abs(ms);
  const h = Math.floor(t / 3_600_000);
  const m = Math.floor((t % 3_600_000) / 60_000);
  const s = (t % 60_000) / 1000;
  const sec = t < 10_000 ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
  const out = h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  return neg ? `−${out}` : out;
}

/** Duration in seconds for "time spent": 0.4s, 12s, 1m 05s. */
export function formatSpent(ms: number | undefined): string {
  if (ms === undefined) return '–';
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)}s`;
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  const m = Math.floor(ms / 60_000);
  return `${m}m ${String(Math.round((ms % 60_000) / 1000)).padStart(2, '0')}s`;
}

export function formatTc(tc: TimeControl): string {
  if (tc.dailySec) return `${Math.round(tc.dailySec / 86400)} day${tc.dailySec >= 172800 ? 's' : ''}`;
  if (!tc.baseSec && !tc.incSec) return tc.raw || '–';
  const base = tc.baseSec % 60 === 0 ? String(tc.baseSec / 60) : `${tc.baseSec}s`;
  return `${base}+${tc.incSec}`;
}

export function formatPct(x: number | undefined, digits = 1): string {
  return x === undefined || Number.isNaN(x) ? '–' : x.toFixed(digits);
}

export type Outcome = 'win' | 'loss' | 'draw' | 'unknown';

export function outcomeFor(game: Game, color: Color | undefined): Outcome {
  if (game.result === '1/2-1/2') return 'draw';
  if (game.result === '*' || !color) return 'unknown';
  return (game.result === '1-0') === (color === 'w') ? 'win' : 'loss';
}

export const OUTCOME_LABEL: Record<Outcome, string> = { win: 'Won', loss: 'Lost', draw: 'Draw', unknown: '–' };

export function moveLabel(moveNumber: number, color: Color): string {
  return color === 'w' ? `${moveNumber}.` : `${moveNumber}…`;
}

export function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
