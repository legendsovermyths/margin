import { FOCUS_STEPS, SLOTS, answered, dayKey, openItem, paceOf, planSlots, type DayPlan, type PlanItem } from '@margin/core/trainer/daily';
import { FOCUS_THEME, type KeptFocus } from '@margin/core/coach/focus';
import { FOCUS_THEMES, blindSpots, focusName, recentGames, weeklyFocus } from '@margin/core/trainer/focus';
import { recentGameRating, themeOffsets, trainingLevel } from '@margin/core/trainer/level';
import { rankOwnPuzzles } from '@margin/core/trainer/ownPuzzles';
import { hintTheme, type DailySlot } from '@margin/core/trainer/puzzles';
import type { PuzzleAttemptRow, PuzzleReviewRow } from '../db/rows';
import { MIN_QUIET, type Pick, type PuzzleSource } from './source';

/** Candidates looked at for each puzzle from the set. */
const CHOICES = 5;
/** Rated puzzles before your level can be named without a game rating. */
const KNOWN = 20;
/** Puzzles left from a session this long ago are still at your level. */
const STILL_FITS = 3 * 86_400_000;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Choose a day's whole session. Each puzzle has a reason:
 * - your own recent mistakes, the costly ones first;
 * - the idea of each of those again, in a position you haven't seen;
 * - the week's focus, from easy to see to hard;
 * - your other weak spots, and past misses that are due.
 * Difficulty is set for each tactic, from how you do on it. What an
 * unfinished session (`before`) still had, and the puzzle left open in it,
 * comes first.
 */
export async function buildPlan(source: PuzzleSource, now: number, before?: DayPlan): Promise<DayPlan> {
  const [attempts, reviews, games, summaries] = await source.everything();
  const day = dayKey(now);
  // What you chose to work on comes before what a week's results suggest.
  const working = (await source.deps.load<KeptFocus | null>('coach.focus'))?.value ?? undefined;
  const chosenTheme = working && FOCUS_THEME[working.id];
  const focus = chosenTheme ?? weeklyFocus(summaries, attempts, now);
  const because = `${cap(focusName(focus))}, ${chosenTheme ? 'for what you’re working on' : 'this week’s focus'}`;
  const spots = blindSpots(summaries, attempts, now);
  const rating = await source.deps.rating();
  const gameRating = recentGameRating(games, now);
  const level = trainingLevel(rating, gameRating);
  const offset = themeOffsets(attempts);
  const mine = await source.fromGames(games);

  // Counts as tried from here on, so nothing is chosen twice and one game doesn't fill the list.
  const tried = [...attempts];
  const chosen = new Set<string>();
  const take = (item: PlanItem): PlanItem => {
    const { puzzle: p, slot } = item;
    chosen.add(p.id);
    tried.push({ puzzleId: p.id, at: now, puzzleRating: p.rating, themes: p.themes, solved: false, assisted: false, timeMs: 0, rated: false, source: item.source, puzzle: p, daily: { day, slot, focus } });
    return item;
  };
  const kept = leftFrom(before, attempts, focus, now);
  const own = () => rankOwnPuzzles(mine.own, tried, { now, focus, today: day })[0];
  const due = dueNow(reviews, attempts, now);
  const { slots, shortSize, minutes } = planSlots({
    pace: paceOf(attempts),
    games: rankOwnPuzzles(mine.own, attempts, { now, today: day }).filter((p) => p.id !== kept.open?.puzzle.id).length + (kept.open?.slot === 'game' ? 1 : 0),
    reviews: due.length,
    quiet: mine.quiet.length >= MIN_QUIET,
  });

  const bank = async (slot: DailySlot, theme: string | undefined, success: number, why?: string): Promise<PlanItem | undefined> => {
    const pick = await source.fromSet(level + (theme ? offset(theme) : 0), success, theme ? [theme] : [], tried, CHOICES);
    // Without a puzzle on the theme, any will do, but the reason no longer holds.
    return pick ? item(slot, pick, theme && !pick.puzzle.themes.includes(theme) ? undefined : why) : undefined;
  };

  /** Ideas from your games still to be met again. */
  const ideas: { theme: string; why: string }[] = [];
  const weak = weakSpots(spots, focus, recentGames(summaries).length);
  let mixes = 0;
  let focused = 0;
  const choose = async (slot: DailySlot): Promise<PlanItem | undefined> => {
    const left = [...(kept.open ? [kept.open] : []), ...kept.rest].find((x) => x.slot === slot && !chosen.has(x.puzzle.id));
    if (left) return left;
    switch (slot) {
      case 'game': {
        const p = own();
        return p && item(slot, await source.mistake(p));
      }
      case 'review': {
        const p = due.find((d) => !chosen.has(d.id));
        return p && { puzzle: p, slot, source: 'review', rated: false };
      }
      case 'judge':
      case 'defend': {
        const pick = await source[slot](level, games, tried, now);
        return pick ? item(slot, pick) : undefined;
      }
      case 'warmup':
        return bank(slot, focus, SLOTS.warmup.success, because);
      case 'focus':
        return bank(slot, focus, FOCUS_STEPS[Math.min(focused++, FOCUS_STEPS.length - 1)]!, because);
      case 'mix': {
        const next = ideas.shift() ?? weak[mixes++ % weak.length]!;
        return bank(slot, next.theme, SLOTS.mix.success, next.why);
      }
      case 'stretch':
        return bank(slot, undefined, SLOTS.stretch.success);
    }
  };

  const items: PlanItem[] = [];
  for (const slot of slots) {
    const next = (await choose(slot)) ?? (slot === 'mix' ? undefined : await choose('mix'));
    if (!next) continue;
    items.push(take(next));
    const idea = next.slot === 'game' ? hintTheme(next.puzzle) : undefined;
    const against = next.puzzle.source?.opponent;
    if (idea && idea !== focus) ideas.push({ theme: idea, why: `The same idea as in your game${against ? ` against ${against}` : ''}` });
  }
  if (!items.length) throw new Error('No puzzles to choose from');

  const spot = spots.find((s) => s.theme === focus);
  return {
    day,
    // A review made on a device whose clock runs ahead is part of this too.
    builtAt: Math.max(now, ...games.map((g) => g.analysedAt ?? 0)),
    level,
    ...(gameRating ? { basis: { rating: gameRating.rating, timeClass: gameRating.timeClass } } : attempts.filter((a) => a.rated).length >= KNOWN ? { basis: 'puzzles' as const } : {}),
    focus,
    ...(chosenTheme ? { working: true as const } : {}),
    ...(spot?.inGames ? { seen: { ...spot.inGames, games: recentGames(summaries).length } } : {}),
    items,
    stretch: await choose('stretch'),
    shortSize: Math.min(shortSize, items.length),
    minutes,
  };
}

const item = (slot: DailySlot, { puzzle, opts }: Pick, why?: string): PlanItem => ({
  puzzle,
  slot,
  source: opts.source,
  rated: opts.rated,
  ...(opts.mode ? { mode: opts.mode } : {}),
  ...(opts.prompt ? { prompt: opts.prompt } : {}),
  ...(opts.blind ? { blind: true } : {}),
  ...(why ? { why } : {}),
});

/** Past misses that have come round, oldest first. */
function dueNow(reviews: readonly PuzzleReviewRow[], attempts: readonly PuzzleAttemptRow[], now: number) {
  const latest = new Map(attempts.map((a) => [a.puzzleId, a.puzzle]));
  return reviews
    .filter((r) => r.dueAt <= now)
    .sort((a, b) => a.dueAt - b.dueAt)
    .flatMap((r) => latest.get(r.puzzleId) ?? []);
}

/** What an earlier list still had to offer. Your own positions and past misses are ranked anew instead, so last night's game comes in. */
function leftFrom(before: DayPlan | undefined, attempts: readonly PuzzleAttemptRow[], focus: string, now: number): { open?: PlanItem; rest: PlanItem[] } {
  if (!before || now - before.builtAt > STILL_FITS) return { rest: [] };
  const done = answered(attempts, before.day);
  const open = openItem(before, done);
  const fits = (x: PlanItem) => x.slot !== 'game' && x.slot !== 'review' && (x.slot === 'judge' || x.slot === 'defend' || before.focus === focus);
  return { open, rest: before.items.filter((x) => x !== open && fits(x) && !done.has(x.puzzle.id)) };
}

/** Your costliest tactics after the focus, each with why it is there; common ones when little is known. */
function weakSpots(spots: ReturnType<typeof blindSpots>, focus: string, games: number): { theme: string; why: string }[] {
  const costly = spots.filter((s) => s.theme !== focus && s.cost > 0.05).slice(0, 3);
  const out = costly.map((s) => {
    const n = s.inGames?.missed ?? 0;
    return { theme: s.theme, why: n > 1 ? `${cap(s.name)}: you missed ${n} in your last ${games === 1 ? 'game' : `${games} games`}` : `${cap(s.name)}, another of your weak spots` };
  });
  for (const theme of FOCUS_THEMES) {
    if (out.length >= 3) break;
    if (theme !== focus && !out.some((x) => x.theme === theme)) out.push({ theme, why: `${cap(focusName(theme))}, to keep the mix varied` });
  }
  return out;
}
