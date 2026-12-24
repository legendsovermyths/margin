import { focusName, focusTrend, weekStart } from './focus';
import { DEFAULT_RATING } from './glicko2';
import type { GameSummary } from '../pipeline/passes';
import type { Attempt, DailySlot } from './puzzles';

/**
 * The daily session: 15–20 minutes built from your own mistakes, the week's
 * focus and past misses. Nothing about a session is stored: each attempt
 * carries the day it belongs to, and everything here is worked out from
 * those, so a session can be left and picked up again, on another device too.
 */

const DAY = 86_400_000;
const MIN = 60_000;

/** How often each kind of puzzle should be solved cleanly, and a typical player's median solving time. The times are estimates until your own pace is known. */
export const SLOTS: Record<DailySlot, { success: number; seconds: number }> = {
  warmup: { success: 0.9, seconds: 15 },
  game: { success: 0.65, seconds: 60 },
  focus: { success: 0.8, seconds: 45 },
  judge: { success: 0.7, seconds: 45 },
  defend: { success: 0.7, seconds: 50 },
  review: { success: 0.8, seconds: 35 },
  stretch: { success: 0.55, seconds: 90 },
};
/** Seconds spent reading the outcome after a clean solve and after a miss (with the retry), and moving on. */
const AFTER_CLEAN = 8;
const AFTER_MISS = 35;
const MOVING_ON = 5;
/** Times spread out around the median; this turns the median into the mean. */
const MEAN_OVER_MEDIAN = 1.28;

export interface Length {
  /** New puzzles stop once the plan reaches this. */
  target: number;
  /** The opening run of puzzles may go up to this. */
  cap: number;
  opening: DailySlot[];
  /** However quick you are. */
  most: number;
  /** Time is kept for a harder puzzle at the end. */
  stretch: boolean;
}

const FULL: Length = { target: 17 * MIN, cap: 19 * MIN, opening: ['warmup', 'game', 'focus', 'judge', 'focus', 'review'], most: 24, stretch: true };
const SHORT: Length = { target: 8 * MIN, cap: 10 * MIN, opening: ['warmup', 'game', 'focus', 'review'], most: 12, stretch: false };
const THEN: DailySlot[] = ['game', 'defend', 'focus', 'judge', 'focus', 'review'];
/** Always this many puzzles, however slow, and a day counts once they are done. */
export const MIN_PUZZLES = 4;
/** The recap. */
const RECAP = 45_000;

export const lengthOf = (short: boolean): Length => (short ? SHORT : FULL);

/** Expected time for a puzzle, reading included (ms), at `pace` (1: typical, 2: twice as slow). */
export function expectedMs(slot: DailySlot, pace: number): number {
  const { success, seconds } = SLOTS[slot];
  return 1000 * (seconds * MEAN_OVER_MEDIAN * pace + success * AFTER_CLEAN + (1 - success) * AFTER_MISS + MOVING_ON);
}

/** Local date, YYYY-MM-DD. */
export function dayKey(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const dayAttempts = <T extends Attempt>(attempts: readonly T[], day: string): T[] => attempts.filter((a) => a.daily?.day === day).sort((a, b) => a.at - b.at);

/** Your solving pace against the typical times, from recent clean solves; starts at 1 and trusts you more with each one. */
export function paceOf(attempts: readonly Attempt[]): number {
  const solved = attempts
    .filter((a) => a.daily && a.solved && a.timeMs > 0)
    .sort((a, b) => b.at - a.at)
    .slice(0, 40);
  const sum = solved.reduce((s, a) => s + Math.log(Math.min(a.timeMs, 3 * MIN) / 1000 / SLOTS[a.daily!.slot].seconds), 0);
  return Math.min(3, Math.max(0.4, Math.exp(sum / (solved.length + 4))));
}

/** Longer than this between puzzles is a break, and isn't counted. */
const BREAK = 3 * MIN;

/** Time spent on a day's puzzles: solving, and reading in between, without the breaks. `now` adds the time since the last one. */
export function activeMs(day: readonly Attempt[], now?: number): number {
  let total = 0;
  day.forEach((a, i) => {
    const solving = Math.min(a.timeMs, 5 * MIN);
    const prev = day[i - 1];
    const between = prev ? a.at - a.timeMs - prev.at : 0;
    total += solving + (between > 0 && between < BREAK ? between : 0);
  });
  const last = day[day.length - 1];
  const since = last && now !== undefined ? now - last.at : 0;
  return total + (since > 0 && since < BREAK ? since : 0);
}

/**
 * The next kind of puzzle, or 'done'. Each is chosen by the time left rather
 * than from a fixed list, so quick solvers get more puzzles and slower ones
 * fewer, and both finish on time.
 */
export function nextSlot(i: { day: readonly Attempt[]; elapsedMs: number; pace: number; short: boolean; games: number; reviews: number; /** There are quiet positions to mix in. */ quiet: boolean }): DailySlot | 'done' {
  const len = lengthOf(i.short);
  const n = i.day.filter((a) => a.daily?.slot !== 'stretch').length;
  if (i.day.length > n || n >= len.most) return 'done';
  const wanted = n < len.opening.length ? len.opening[n]! : THEN[(n - len.opening.length) % THEN.length]!;
  const slot = (wanted === 'game' && !i.games) || (wanted === 'review' && !i.reviews) || (wanted === 'judge' && !i.quiet) ? 'focus' : wanted;
  if (n < MIN_PUZZLES) return slot;
  const end = i.elapsedMs + expectedMs(slot, i.pace) + RECAP;
  if (n < len.opening.length) return end <= len.cap ? slot : 'done';
  return end + (len.stretch ? expectedMs('stretch', i.pace) : 0) <= len.target ? slot : 'done';
}

/** How far through the session you are, 0–1. */
export function progressOf(day: readonly Attempt[], elapsedMs: number, short: boolean): number {
  const len = lengthOf(short);
  const byTime = elapsedMs / (len.target - RECAP - (len.stretch ? expectedMs('stretch', 1) : 0));
  return Math.min(0.97, Math.max(byTime, (day.length / MIN_PUZZLES) * 0.25));
}

/** Two misses in a row ease the next puzzle a little. */
export function easing(day: readonly Attempt[]): number {
  const last = day.slice(-2);
  return last.length === 2 && last.every((a) => !a.solved) ? 100 : 0;
}

/** Monday to Sunday of this week: whether you trained, and which day is today. */
export function weekMarks(attempts: readonly Attempt[], now: number): { day: string; done: boolean; today: boolean }[] {
  const counts = new Map<string, number>();
  for (const a of attempts) if (a.daily) counts.set(a.daily.day, (counts.get(a.daily.day) ?? 0) + 1);
  const start = new Date(weekStart(now));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const day = dayKey(d.getTime());
    return { day, done: (counts.get(day) ?? 0) >= MIN_PUZZLES, today: day === dayKey(now) };
  });
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What today's session holds, as short lines for the start card. */
export function todayLines(i: { games: number; reviews: number; focus: string; /** You have reviewed games to draw on. */ reviewed: boolean; short?: boolean }): string[] {
  const games = Math.min(i.games, i.short ? 1 : 3);
  const reviews = Math.min(i.reviews, i.short ? 1 : 2);
  return [
    ...(games ? [`${count(games, 'position')} from your own games`] : []),
    `This week’s focus: ${focusName(i.focus)}`,
    ...(reviews ? [`${count(reviews, 'puzzle')} you missed before`] : []),
    ...(i.reviewed ? [] : ['Review games to add your own mistakes']),
  ];
}

/** Rated puzzles before the rating is worth comparing. */
const SETTLED = 20;

export interface Recap {
  headline: string;
  lines: string[];
}

/** The end of a session in a few sentences, each only when there is something to say. */
export function recapOf(attempts: readonly Attempt[], summaries: readonly GameSummary[], day: string): Recap {
  const today = dayAttempts(attempts, day);
  const clean = today.filter((a) => a.solved).length;
  const minutes = Math.max(1, Math.round(activeMs(today) / MIN));
  const lines: string[] = [];

  const games = today.filter((a) => a.daily!.slot === 'game');
  if (games.length) lines.push(`You solved ${games.filter((a) => a.solved).length} of ${count(games.length, 'position')} from your own games.`);

  const focus = today[0]?.daily?.focus;
  if (focus) {
    const on = (xs: readonly Attempt[]) => xs.filter((a) => a.daily?.slot === 'focus' && a.themes.includes(focus));
    const now = on(today);
    const earlier = attempts.filter((a) => a.daily && a.daily.day < day && a.daily.focus === focus).sort((a, b) => a.at - b.at);
    const before = on(dayAttempts(earlier, earlier[earlier.length - 1]?.daily?.day ?? ''));
    const share = (xs: readonly Attempt[]) => `${xs.filter((a) => a.solved).length} of ${xs.length}`;
    const name = focusName(focus);
    if (now.length) lines.push(`${name.charAt(0).toUpperCase()}${name.slice(1)}: ${share(now)}${before.length ? `, after ${share(before)} last time` : ''}.`);
    const trend = focusTrend(summaries, focus);
    if (trend && trend.recent + trend.before > 0) lines.push(`In your last ${trend.games} games you missed ${trend.recent}, against ${trend.before} in the ${trend.games} before.`);
  }

  const rated = attempts.filter((a) => a.rated && a.ratingAfter !== undefined).sort((a, b) => a.at - b.at);
  const first = rated.findIndex((a) => a.daily?.day === day);
  const last = today.filter((a) => a.rated && a.ratingAfter !== undefined).pop();
  if (first >= 0 && last) {
    const from = Math.round(rated[first - 1]?.ratingAfter ?? DEFAULT_RATING.rating);
    const to = Math.round(last.ratingAfter!);
    // A new rating swings widely, so its changes mean little yet.
    if (rated.length < SETTLED) lines.push(`Puzzle rating ${to}, still finding your level.`);
    else lines.push(to === from ? `Puzzle rating unchanged at ${to}.` : `Puzzle rating ${to}, ${to > from ? 'up' : 'down'} ${Math.abs(to - from)}.`);
  }
  const missed = today.length - clean;
  if (missed) lines.push(`${count(missed, 'miss', 'misses')} will come back over the next days.`);
  return { headline: `${clean} of ${today.length} solved cleanly in ${count(minutes, 'minute')}`, lines };
}

/** What a puzzle in the session is, without giving its theme away. */
export function slotLabel(slot: DailySlot, source?: { opponent?: string; playedAt?: number }, now = Date.now()): string {
  switch (slot) {
    case 'warmup':
      return 'Warm-up';
    case 'game':
      return `Your game${source?.opponent ? ` against ${source.opponent}` : ''}${source?.playedAt ? `, ${ago(source.playedAt, now)}` : ''}`;
    case 'focus':
      return 'New puzzle';
    case 'judge':
      return 'Your move';
    case 'defend':
      return 'Defence';
    case 'review':
      return 'You missed this before';
    case 'stretch':
      return 'A harder one';
  }
}

function ago(at: number, now: number): string {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(at)) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  if (days < 700) return `${Math.round(days / 30)} months ago`;
  return `${Math.round(days / 365)} years ago`;
}
