import type { Week } from '@margin/core/coach/week';
import { CLASS_NAME } from '@margin/core/journey/milestones';
import type { StatRow } from '@margin/core/play/stats';
import type { TimeClass } from '@margin/core/types';
import { capitalise, formatDate, formatPct } from '../lib/format';

/** "15 won, 1 drawn, 5 lost" */
export function resultsText(r: { won: number; drawn: number; lost: number }): string {
  return [r.won && `${r.won} won`, r.drawn && `${r.drawn} drawn`, r.lost && `${r.lost} lost`].filter(Boolean).join(', ') || 'None';
}

export const className = (c: TimeClass) => capitalise(CLASS_NAME[c] || 'other');

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

export const changeText = (by: number, days: number) => `${signed(by)} in ${days} ${days === 1 ? 'day' : 'days'}`;

/** The week in lines: a label, what to say, and the game to open. */
export function weekLines(w: Week): { label: string; text: string; gameId?: string }[] {
  const acc = w.accuracy;
  const by = acc?.before === undefined ? undefined : acc.value - acc.before;
  return [
    { label: 'Games', text: `${w.games}: ${resultsText(w)}` },
    ...w.ratings.map((r) => ({ label: className(r.timeClass), text: `${r.from} to ${r.to} (${signed(r.to - r.from)})` })),
    ...(acc ? [{ label: 'Accuracy', text: `${formatPct(acc.value)}${by === undefined ? '' : `, ${Math.abs(by) < 1 ? 'about the same as' : `${Math.abs(by).toFixed(1)} ${by > 0 ? 'above' : 'below'}`} the weeks before`}` }] : []),
    ...(w.best ? [{ label: 'Best moment', ...w.best }] : []),
    ...(w.cost ? [{ label: 'What cost most', ...w.cost }] : []),
  ];
}

export const weekTitle = (w: Week) => (w.current ? 'This week' : `Week of ${formatDate(w.from)}`);

/** Who you play a won position against. */
export const sparringText = (elo: number | null) => (elo === null ? 'Stockfish at full strength' : `Stockfish at ${elo}`);

export const winShare = (r: Pick<StatRow, 'won' | 'games'>) => `${Math.round((100 * r.won) / r.games)}%`;
