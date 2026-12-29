import { focusName, focusTrend, weekStart } from './focus';
import { DEFAULT_RATING } from './glicko2';
import type { GameSummary } from '../pipeline/passes';
import type { TimeClass } from '../types';
import type { Attempt, DailySlot, Place, Puzzle } from './puzzles';

/**
 * The daily session: 15–20 minutes built from your own mistakes, the week's
 * focus, your other weak spots and past misses. The whole list is chosen
 * before you start and stored as a DayPlan that syncs, so a session can be
 * left at any move and picked up again, on another device too. What was
 * solved is read from the attempts, which carry the day they belong to.
 */

const DAY = 86_400_000;
const MIN = 60_000;
const HOUR = 60 * MIN;

/** One puzzle of the day's list: what it is, how to play it and why it was chosen. */
export interface PlanItem {
  puzzle: Puzzle;
  slot: DailySlot;
  source: 'bank' | 'games' | 'review';
  rated: boolean;
  mode?: Attempt['mode'];
  prompt?: string;
  blind?: boolean;
  /** Said once the puzzle is over: before, it would give the tactic away. */
  why?: string;
}

/** A day's session, as stored and synced. The list never changes once it is started. */
export interface DayPlan {
  day: string;
  builtAt: number;
  /** The puzzle level it was made for. */
  level: number;
  /** What the level rests on, when that is enough to mention: your recent games, or your puzzles alone. */
  basis?: { rating: number; timeClass: TimeClass } | 'puzzles';
  focus: string;
  /** It trains what you chose to work on (coach/focus.ts), not the week's own pick. */
  working?: true;
  /** How often you missed the focus in recent games, or allowed it. */
  seen?: { missed: number; allowed: number; games: number };
  items: PlanItem[];
  /** The harder puzzle offered at the end. */
  stretch?: PlanItem;
  /** How many of `items` make the short session. */
  shortSize: number;
  /** Expected minutes, in full and short. */
  minutes: [number, number];
  /** Set by the first puzzle shown. */
  started?: boolean;
  /** The short session was chosen. */
  short?: boolean;
  /** The puzzle being solved. */
  open?: Place;
}

/** How often each kind of puzzle should be solved cleanly, and a typical player's median solving time. The times are estimates until your own pace is known. */
export const SLOTS: Record<DailySlot, { success: number; seconds: number }> = {
  warmup: { success: 0.9, seconds: 15 },
  game: { success: 0.65, seconds: 60 },
  focus: { success: 0.77, seconds: 45 },
  mix: { success: 0.75, seconds: 45 },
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

/** Focus puzzles start where the pattern is easy to see and get harder. */
export const FOCUS_STEPS = [0.85, 0.77, 0.7];

/** With the harder puzzle at the end; without it, about 16 minutes. */
const TARGET = 18.5 * MIN;
const SHORT_TARGET = 8.5 * MIN;
/** However quick you are. */
const MOST = 22;
/** The order things come in. The kinds are mixed, so each tactic has to be recognised and not just repeated. */
const OPENING: DailySlot[] = ['warmup', 'game', 'focus', 'review', 'mix', 'judge', 'focus', 'game', 'mix'];
const THEN: DailySlot[] = ['defend', 'focus', 'game', 'review', 'mix', 'judge'];
/** Always this many puzzles, however slow, and a day counts once they are done. */
export const MIN_PUZZLES = 4;
/** The recap. */
const RECAP = 45_000;

/** Expected time for a puzzle, reading included (ms), at `pace` (1: typical, 2: twice as slow). */
export function expectedMs(slot: DailySlot, pace: number): number {
  const { success, seconds } = SLOTS[slot];
  return 1000 * (seconds * MEAN_OVER_MEDIAN * pace + success * AFTER_CLEAN + (1 - success) * AFTER_MISS + MOVING_ON);
}

/** Local date, YYYY-MM-DD. */
function dateKey(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A training day runs from 4 in the morning, so a late session isn't cut off at midnight. */
const DAY_STARTS = 4 * HOUR;
export const dayKey = (at: number): string => dateKey(at - DAY_STARTS);

/**
 * When a plan counts as last changed, for sync. One you have begun always
 * beats one another device made that day without knowing about it, however
 * much later, and any plan beats the day before's.
 */
export function planStamp(plan: Pick<DayPlan, 'started' | 'builtAt'>, now: number): number {
  if (plan.started) return now;
  const start = new Date(plan.builtAt - DAY_STARTS).setHours(0, 0, 0, 0) + DAY_STARTS;
  return Math.round(start + (plan.builtAt - start) / 1000);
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
 * The kinds of puzzle in a session, sized to `pace` so that quick solvers get
 * more puzzles and slower ones fewer, and both take about as long. What there
 * is none of gives way to the focus or another weak spot.
 */
export function planSlots(i: { pace: number; games: number; reviews: number; /** There are quiet positions to mix in. */ quiet: boolean }): { slots: DailySlot[]; shortSize: number; minutes: [number, number] } {
  const slots: DailySlot[] = [];
  let { games, reviews } = i;
  let ms = 0;
  let shortSize = 0;
  let shortMs = 0;
  const spare = expectedMs('stretch', i.pace);
  while (slots.length < MOST) {
    const n = slots.length;
    const wanted = n < OPENING.length ? OPENING[n]! : THEN[(n - OPENING.length) % THEN.length]!;
    const slot = wanted === 'game' && !games ? 'focus' : (wanted === 'review' && !reviews) || (wanted === 'judge' && !i.quiet) ? 'mix' : wanted;
    const after = ms + expectedMs(slot, i.pace);
    if (n >= MIN_PUZZLES && after + spare + RECAP > TARGET) break;
    if (n < MIN_PUZZLES || after + RECAP <= SHORT_TARGET) [shortSize, shortMs] = [n + 1, after];
    if (slot === 'game') games--;
    if (slot === 'review') reviews--;
    slots.push(slot);
    ms = after;
  }
  const minutes = (x: number) => Math.round((x + RECAP) / MIN);
  return { slots, shortSize, minutes: [minutes(ms), minutes(shortMs)] };
}

/** The part of the list being done: all of it, or the short session. */
export const inPlay = (plan: DayPlan): PlanItem[] => (plan.short ? plan.items.slice(0, plan.shortSize) : plan.items);

/** Puzzles of today's session answered so far, right or wrong. */
export const answered = (attempts: readonly Attempt[], day: string): Set<string> => new Set(dayAttempts(attempts, day).map((a) => a.puzzleId));

/** The puzzle you are in the middle of. One already answered counts only if it is still being worked out after a miss. */
export function openItem(plan: DayPlan, done: ReadonlySet<string>): PlanItem | undefined {
  const { open } = plan;
  if (!open || (done.has(open.puzzleId) && !open.failed)) return undefined;
  return [...plan.items, ...(plan.stretch ? [plan.stretch] : [])].find((x) => x.puzzle.id === open.puzzleId);
}

/** Monday to Sunday of this week: whether you trained, and which day is today. */
export function weekMarks(attempts: readonly Attempt[], now: number): { day: string; done: boolean; today: boolean }[] {
  const counts = new Map<string, number>();
  for (const a of attempts) if (a.daily) counts.set(a.daily.day, (counts.get(a.daily.day) ?? 0) + 1);
  const start = new Date(weekStart(now - DAY_STARTS));
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    const day = dateKey(d.getTime());
    return { day, done: (counts.get(day) ?? 0) >= MIN_PUZZLES, today: day === dayKey(now) };
  });
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

/** What the session holds and why, as short lines for the start card. `reviewed`: there are reviewed games to draw on. */
export function planLines(plan: DayPlan, items: readonly PlanItem[], reviewed: boolean, now: number): string[] {
  const own = items.filter((x) => x.slot === 'game');
  const latest = own.map((x) => x.puzzle.source!).sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0))[0];
  const from = latest?.opponent ? `, ${own.length > 1 ? 'the latest' : 'played'} against ${latest.opponent}${latest.playedAt ? ` ${ago(latest.playedAt, now)}` : ''}` : '';
  const reviews = items.filter((x) => x.slot === 'review').length;
  const { missed, allowed, games } = plan.seen ?? { missed: 0, allowed: 0, games: 0 };
  const cost = missed || allowed ? `, ${missed ? `missed ${times(missed)}` : `allowed ${times(allowed)}`} in your last ${games === 1 ? 'game' : `${games} games`}` : '';
  const { basis } = plan;
  return [
    ...(own.length ? [`${count(own.length, 'position')} from your own games${from}`] : []),
    `${plan.working ? 'For what you’re working on' : 'This week’s focus'}: ${focusName(plan.focus)}${cost}`,
    ...(reviews ? [`${count(reviews, 'puzzle')} you missed before`] : []),
    ...(basis ? [`Set to your level, from your ${basis === 'puzzles' ? 'puzzle results' : `${basis.timeClass} rating of ${basis.rating} and your puzzles`}`] : []),
    ...(reviewed ? [] : ['Review games to add your own mistakes']),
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
    case 'mix':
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
