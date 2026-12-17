import type { Color, TimeClass, TimeControl } from '@shared/types';

/** Parse a PGN TimeControl tag: "600", "180+2", "1/86400", "-", "40/7200:3600". */
export function parseTimeControl(raw: string | undefined): TimeControl {
  const r = (raw ?? '').trim();
  if (!r || r === '-' || r === '?') return { baseSec: 0, incSec: 0, raw: r };
  const daily = /^1\/(\d+)$/.exec(r);
  if (daily) return { baseSec: 0, incSec: 0, dailySec: Number(daily[1]), raw: r };
  // Multi-stage controls: use the first stage.
  const first = r.split(':')[0] ?? r;
  const stage = first.includes('/') ? (first.split('/')[1] ?? first) : first;
  const m = /^(\d+)(?:\+(\d+(?:\.\d+)?))?$/.exec(stage);
  if (!m) return { baseSec: 0, incSec: 0, raw: r };
  return { baseSec: Number(m[1]), incSec: m[2] ? Number(m[2]) : 0, raw: r };
}

/** chess.com / lichess style classification by estimated duration (base + 40·inc). */
export function timeClassOf(tc: TimeControl): TimeClass {
  if (tc.dailySec) return 'daily';
  if (!tc.baseSec && !tc.incSec) return 'unknown';
  const est = tc.baseSec + 40 * tc.incSec;
  if (est < 180) return 'bullet';
  if (est < 600) return 'blitz';
  if (est < 1800) return 'rapid';
  return 'classical';
}

/** Parse a clock string "h:mm:ss(.f)" or "m:ss" into milliseconds. */
export function parseClock(s: string): number | undefined {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(s.trim());
  if (!m) return undefined;
  const h = m[1] ? Number(m[1]) : 0;
  return Math.round(((h * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000);
}

/** Extract `[%clk ...]` from a PGN comment. */
export function clockFromComment(comment: string): number | undefined {
  const m = /\[%clk\s+([0-9:.]+)\]/.exec(comment);
  return m?.[1] ? parseClock(m[1]) : undefined;
}

/**
 * Time spent per ply, from remaining clocks after each move.
 * spent[i] = clockBefore(mover) − clock[i] + increment, where clockBefore is the
 * mover's previous clock (or the base time for their first move).
 * Returns undefined entries where the computation isn't possible.
 */
export function timeSpent(
  clocksMs: readonly (number | undefined)[],
  tc: TimeControl,
  firstMover: Color = 'w',
): (number | undefined)[] {
  if (tc.dailySec) return clocksMs.map(() => undefined);
  const baseMs = tc.baseSec * 1000;
  const incMs = tc.incSec * 1000;
  const last: Record<Color, number | undefined> = { w: baseMs || undefined, b: baseMs || undefined };
  return clocksMs.map((clk, i) => {
    const mover: Color = (i % 2 === 0) === (firstMover === 'w') ? 'w' : 'b';
    const prev = last[mover];
    last[mover] = clk;
    if (clk === undefined || prev === undefined) return undefined;
    return Math.max(0, prev - clk + incMs);
  });
}
