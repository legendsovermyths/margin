import { describe, expect, it } from 'vitest';
import type { Game } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import type { DayPlan } from '@margin/core/trainer/daily';
import { DEFAULT_RATING } from '@margin/core/trainer/glicko2';
import type { DailySlot, Puzzle } from '@margin/core/trainer/puzzles';
import type { Kept } from '@margin/core/sync/records';
import type { PuzzleAttemptRow, PuzzleReviewRow } from '../db/rows';
import type { PuzzleQuery } from '../puzzles/types';
import { Daily, type DailyPick } from './daily';
import { gamesToReview } from './newGames';
import { Practice } from './practice';
import { PuzzleSource, recentBankIds } from './source';

const NOW = new Date(2026, 11, 23, 9, 0).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Until what was kept is written. */
const saved = () => new Promise((r) => setTimeout(r));
const puzzle = (id: string, themes: string[] = []): Puzzle => ({ id, fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1', moves: [], rating: 1300, rd: 70, popularity: 90, plays: 1000, themes });

/** A device with a bank that always answers, a solver who takes 40 s, and a clock that follows. */
function device(o: { missed?: Puzzle[]; own?: Puzzle[]; summaries?: GameSummary[] } = {}) {
  let now = NOW;
  let n = 0;
  const attempts: PuzzleAttemptRow[] = (o.missed ?? []).map((p, i) => ({ puzzleId: p.id, at: NOW - 3 * DAY + i, puzzleRating: p.rating, themes: p.themes, solved: false, assisted: false, timeMs: 1000, rated: true, puzzle: p, source: 'bank' }));
  const reviews: PuzzleReviewRow[] = attempts.map((a) => ({ puzzleId: a.puzzleId, step: 0, dueAt: NOW - DAY }));
  const queries: PuzzleQuery[] = [];
  const kept = new Map<string, Kept>();
  const games: Game[] = [];
  const own = [...(o.own ?? [])];
  const source = new PuzzleSource({
    attempts: async () => attempts,
    reviews: async () => reviews,
    games: async () => games,
    summaries: async () => o.summaries ?? [],
    review: async () => ({ plies: [], annotations: [] }),
    rating: async () => DEFAULT_RATING,
    nextPuzzle: async (q) => {
      queries.push(q);
      return puzzle(`b${++n}`, q.themes);
    },
    extend: async (p) => p,
    load: async <T,>(key: string) => kept.get(key) as Kept<T> | undefined,
    save: async (key, value, at) => void kept.set(key, { at, value: structuredClone(value) }),
  });
  source.fromGames = async () => ({ own, allowed: [], quiet: [] });
  const daily = new Daily(source, () => now);
  const answer = (pick: DailyPick, solved = true) => {
    now += 40_000;
    attempts.push({ puzzleId: pick.puzzle.id, at: now, puzzleRating: pick.puzzle.rating, themes: pick.puzzle.themes, solved, assisted: false, timeMs: 40_000, rated: pick.opts.rated, puzzle: pick.puzzle, source: pick.opts.source, daily: pick.opts.daily });
  };
  const solve = async (opts: { short: boolean; stretch?: boolean }): Promise<DailySlot | undefined> => {
    const pick = await daily.next(opts);
    if (!pick) return undefined;
    pick.opts.keep!({ puzzleId: pick.puzzle.id, step: 1, failed: false, spentMs: 0 });
    answer(pick);
    pick.opts.keep!(null);
    await saved();
    now += 10_000;
    return pick.opts.daily!.slot;
  };
  const plan = () => kept.get('tactics.today')!.value as DayPlan;
  return { daily, source, solve, answer, queries, attempts, games, own, kept, plan, wait: (ms: number) => (now += ms), clock: () => now };
}
const own = (id: string, theme: string, playedAt: number): Puzzle => ({ ...puzzle(`g:${id}:9`, [theme]), source: { gameId: id, ply: 9, played: 'Qh5', opponent: `opponent ${id}`, playedAt, loss: 30 } });

describe('Daily', () => {
  it('runs its list to the recap, with a harder puzzle left as a choice', async () => {
    const d = device({ missed: [puzzle('old', ['fork'])] });
    await d.daily.prepare();
    const list = d.plan().items.map((x) => x.slot);
    const slots: (DailySlot | undefined)[] = [];
    for (let s = await d.solve({ short: false }); s; s = await d.solve({ short: false })) slots.push(s);
    expect(slots).toEqual(list);
    expect(slots.filter((s) => s === 'review')).toHaveLength(1);
    let t = await d.daily.today();
    expect(t).toMatchObject({ finished: true, stretch: true, done: list.length, total: list.length });
    expect(t.recap!.headline).toContain(`${slots.length} of ${slots.length} solved cleanly`);
    expect(await d.solve({ short: false, stretch: true })).toBe('stretch');
    t = await d.daily.today();
    expect(t).toMatchObject({ finished: true, stretch: false });
  });

  it('keeps the same puzzle, at the same move, until it is over', async () => {
    const d = device({ own: [own('a', 'pin', NOW - DAY)] });
    await d.solve({ short: false });
    const first = (await d.daily.next({ short: false }))!;
    expect(first).toMatchObject({ label: 'Your game against opponent a, yesterday', position: expect.stringMatching(/^2 of \d+$/) });
    // Looked at, not touched.
    first.opts.keep!({ puzzleId: first.puzzle.id, step: 1, failed: false, spentMs: 0 });
    await saved();
    d.wait(5 * HOUR);
    expect((await d.daily.next({ short: false }))!.puzzle.id).toBe(first.puzzle.id);
    // Missed, then left before finding the answer.
    d.answer(first, false);
    first.opts.keep!({ puzzleId: first.puzzle.id, step: 3, failed: true, spentMs: 9000 });
    await saved();
    const again = (await d.daily.next({ short: false }))!;
    expect(again.puzzle.id).toBe(first.puzzle.id);
    expect(again.opts.at).toMatchObject({ step: 3, failed: true });
    expect(await d.daily.today()).toMatchObject({ done: 1, resume: true, finished: false });
    again.opts.keep!(null);
    await saved();
    expect((await d.daily.next({ short: false }))!.puzzle.id).not.toBe(first.puzzle.id);
  });

  it('takes in a game reviewed before you start, and nothing after', async () => {
    const d = device({ own: [own('a', 'pin', NOW - 3 * DAY)] });
    await d.daily.prepare();
    const before = d.plan();
    d.wait(HOUR);
    d.own.push(own('b', 'fork', NOW));
    d.games.push({ id: 'b', myColor: 'w', analysedAt: d.clock(), playedAt: NOW } as Game);
    expect(await d.daily.today()).toMatchObject({ wanting: true });
    await d.daily.prepare();
    expect(d.plan().items.find((x) => x.slot === 'game')!.puzzle.id).toBe('g:b:9');
    // The rest of the list stays.
    expect(d.plan().items[0]!.puzzle.id).toBe(before.items[0]!.puzzle.id);
    await d.solve({ short: false });
    const list = d.plan().items.map((x) => x.puzzle.id);
    d.wait(HOUR);
    d.games.push({ id: 'c', myColor: 'w', analysedAt: d.clock(), playedAt: NOW } as Game);
    expect(await d.daily.today()).toMatchObject({ wanting: false });
    await d.daily.prepare();
    expect(d.plan().items.map((x) => x.puzzle.id)).toEqual(list);
  });

  it('starts afresh the next day, first with what was left open', async () => {
    const d = device({ own: [own('a', 'pin', NOW - DAY), own('b', 'fork', NOW - 2 * DAY)] });
    await d.solve({ short: false });
    const left = (await d.daily.next({ short: false }))!;
    d.answer(left, false);
    left.opts.keep!({ puzzleId: left.puzzle.id, step: 1, failed: true, spentMs: 0 });
    await saved();
    const unseen = d.plan().items.filter((x) => x.slot === 'mix' || x.slot === 'focus').map((x) => x.puzzle.id);
    d.wait(DAY);
    expect(await d.daily.today()).toMatchObject({ ready: false, done: 0 });
    await d.daily.prepare();
    const ids = d.plan().items.map((x) => x.puzzle.id);
    expect(d.plan().items.find((x) => x.slot === 'game')!.puzzle.id).toBe(left.puzzle.id);
    // The next list isn't longer, so all of these come from what wasn't reached.
    const carried = d.plan().items.filter((x) => x.slot === 'mix' || x.slot === 'focus').map((x) => x.puzzle.id);
    expect(unseen).toEqual(expect.arrayContaining(carried));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('chooses each puzzle for a reason: your game, its idea again, the focus, then other weak spots', async () => {
    const summary = { gameId: 's', myColor: 'w', playedAt: NOW - DAY, missedMotifs: { w: { pin: 5, fork: 3 }, b: {} }, allowedMotifs: { w: {}, b: {} } } as unknown as GameSummary;
    const d = device({ own: [own('a', 'skewer', NOW - DAY)], summaries: [summary] });
    await d.daily.prepare();
    const { items, focus, stretch } = d.plan();
    expect(focus).toBe('pin');
    expect(items[0]).toMatchObject({ slot: 'warmup', why: 'Pins, this week’s focus', puzzle: { themes: ['pin'] } });
    const mixes = items.filter((x) => x.slot === 'mix');
    expect(mixes[0]).toMatchObject({ why: 'The same idea as in your game against opponent a', puzzle: { themes: ['skewer'] } });
    expect(mixes[1]).toMatchObject({ why: 'Forks: you missed 3 in your last game', puzzle: { themes: ['fork'] } });
    const ids = [...items, stretch!].map((x) => x.puzzle.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Focus puzzles get harder.
    const asked = d.queries.filter((q) => q.themes[0] === 'pin').map((q) => q.minRating);
    expect(asked[0]).toBeLessThan(asked[asked.length - 1]!);
    expect(d.queries.every((q) => q.exclude!.every((id) => !id.startsWith('g:')))).toBe(true);
    expect(recentBankIds([{ puzzleId: 'g:a:9', at: 1 }, { puzzleId: 'b1', at: 2 }] as PuzzleAttemptRow[])).toEqual(['b1']);
  });

  it('trains what you chose to work on instead of what the week suggests', async () => {
    const d = device();
    d.kept.set('coach.focus', { at: NOW, value: { id: 'finish', since: NOW, base: { bad: 4, of: 10 } } });
    await d.daily.prepare();
    expect(d.plan().focus).toBe('mateIn2');
    expect(d.plan().items.find((x) => x.slot === 'focus')!.why).toContain('for what you’re working on');
  });

  it('makes an unstarted list again when you choose something else to work on', async () => {
    const d = device();
    await d.daily.prepare();
    expect(await d.daily.today()).toMatchObject({ wanting: false });
    d.wait(HOUR);
    d.kept.set('coach.focus', { at: d.clock(), value: { id: 'finish', since: d.clock(), base: { bad: 4, of: 10 } } });
    expect(await d.daily.today()).toMatchObject({ wanting: true });
    await d.daily.prepare();
    expect(d.plan().focus).toBe('mateIn2');
    expect(await d.daily.today()).toMatchObject({ wanting: false });
  });

  it('the short session is the start of the same list, and can be carried on', async () => {
    const d = device();
    while (await d.solve({ short: true }));
    const n = d.attempts.length;
    expect(n).toBe(d.plan().shortSize);
    expect(await d.daily.today()).toMatchObject({ finished: true, short: true });
    expect(await d.solve({ short: false })).toBeDefined();
    expect(await d.daily.today()).toMatchObject({ finished: false, done: n + 1 });
  });
});

describe('Practice', () => {
  const cfg = { level: 'match', custom: [1000, 1200] as [number, number], themes: [], rated: true };
  it('comes back to the puzzle you left, unless you asked for something else', async () => {
    const d = device({ own: [own('a', 'pin', NOW), own('b', 'fork', NOW)] });
    const practice = new Practice(d.source, d.clock);
    const first = (await practice.next('games', cfg))!;
    const at = { puzzleId: first.puzzle.id, step: 3, failed: true, spentMs: 0 };
    first.opts.keep!(at);
    await saved();
    expect((await practice.resume('games', cfg))!).toMatchObject({ puzzle: { id: first.puzzle.id }, opts: { at } });
    expect(await practice.resume('bank', cfg)).toBeNull();
    d.wait(HOUR);
    // Hours later it waits for Start.
    expect(await practice.resume('games', cfg)).toBeNull();
    expect((await practice.next('games', cfg))!.puzzle.id).toBe(first.puzzle.id);
    first.opts.keep!(null);
    await saved();
    d.attempts.push({ puzzleId: first.puzzle.id, at: d.clock(), puzzle: first.puzzle, themes: [], source: 'games' } as unknown as PuzzleAttemptRow);
    expect((await practice.next('games', cfg))!.puzzle.id).not.toBe(first.puzzle.id);
  });
});

it('reviews only your newest unreviewed games', () => {
  const g = (id: string, daysAgo: number, o: Partial<Game> = {}) => ({ id, playedAt: NOW - daysAgo * DAY, myColor: 'w', plyCount: 60, ...o }) as Game;
  const games = [g('a', 1), g('b', 2, { analysedAt: 1 }), g('c', 3), g('d', 4), g('e', 5), g('short', 0, { plyCount: 4 }), g('theirs', 0, { myColor: undefined }), g('old', 30)];
  expect(gamesToReview(games, NOW).map((x) => x.id)).toEqual(['a', 'c', 'd']);
});
