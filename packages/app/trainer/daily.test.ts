import { describe, expect, it } from 'vitest';
import type { Game } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { DEFAULT_RATING } from '@margin/core/trainer/glicko2';
import type { DailySlot, Puzzle } from '@margin/core/trainer/puzzles';
import type { PuzzleAttemptRow, PuzzleReviewRow } from '../db/rows';
import type { PuzzleQuery } from '../puzzles/types';
import { Daily } from './daily';
import { PuzzleSource, recentBankIds } from './source';
import { gamesToReview } from './newGames';

const NOW = new Date(2026, 11, 23, 9, 0).getTime();
const DAY = 86_400_000;
const puzzle = (id: string, themes: string[] = []): Puzzle => ({ id, fen: '', moves: [], rating: 1300, rd: 70, popularity: 90, plays: 1000, themes });

/** A device with a bank that always answers, a solver who takes 40 s, and a clock that follows. */
function device(o: { games?: Game[]; missed?: Puzzle[] } = {}) {
  let now = NOW;
  let n = 0;
  const attempts: PuzzleAttemptRow[] = (o.missed ?? []).map((p, i) => ({ puzzleId: p.id, at: NOW - 3 * DAY + i, puzzleRating: p.rating, themes: p.themes, solved: false, assisted: false, timeMs: 1000, rated: true, puzzle: p, source: 'bank' }));
  const reviews: PuzzleReviewRow[] = attempts.map((a) => ({ puzzleId: a.puzzleId, step: 0, dueAt: NOW - DAY }));
  const queries: PuzzleQuery[] = [];
  const daily = new Daily(
    new PuzzleSource({
      attempts: async () => attempts,
      reviews: async () => reviews,
      games: async () => o.games ?? [],
      summaries: async () => [] as GameSummary[],
      review: async () => ({ plies: [], annotations: [] }),
      rating: async () => DEFAULT_RATING,
      nextPuzzle: async (q) => {
        queries.push(q);
        return puzzle(`b${++n}`, q.themes);
      },
      extend: async (p) => p,
    }),
    () => now,
  );
  const solve = async (opts: { short: boolean; stretch?: boolean }, solved = true): Promise<DailySlot | undefined> => {
    const pick = await daily.next(opts);
    if (!pick) return undefined;
    now += 40_000;
    attempts.push({ puzzleId: pick.puzzle.id, at: now, puzzleRating: pick.puzzle.rating, themes: pick.puzzle.themes, solved, assisted: false, timeMs: 40_000, rated: pick.opts.rated, puzzle: pick.puzzle, source: pick.opts.source, daily: pick.opts.daily });
    now += 10_000;
    return pick.opts.daily!.slot;
  };
  return { daily, solve, queries, attempts, wait: (ms: number) => (now += ms) };
}

describe('Daily', () => {
  it('runs a session to its recap, with a harder puzzle left as a choice', async () => {
    const d = device({ missed: [puzzle('old', ['fork'])] });
    const slots: (DailySlot | undefined)[] = [];
    for (let s = await d.solve({ short: false }); s; s = await d.solve({ short: false })) slots.push(s);
    expect(slots[0]).toBe('warmup');
    expect(slots.filter((s) => s === 'review')).toHaveLength(1);
    let t = await d.daily.today();
    expect(t).toMatchObject({ finished: true, stretch: true, progress: 1 });
    expect(t.recap!.headline).toContain(`${slots.length} of ${slots.length} solved cleanly`);
    expect(await d.solve({ short: false, stretch: true })).toBe('stretch');
    t = await d.daily.today();
    expect(t).toMatchObject({ finished: true, stretch: false });
  });

  it('can be left for hours and picked up where it was, then starts afresh the next day', async () => {
    const d = device();
    await d.solve({ short: false });
    await d.solve({ short: false });
    d.wait(5 * 3_600_000);
    expect(await d.daily.today()).toMatchObject({ done: 2, finished: false });
    expect((await d.daily.next({ short: false }))!.opts.daily!.slot).toBe('focus');
    d.wait(DAY);
    expect(await d.daily.today()).toMatchObject({ done: 0, finished: false });
  });

  it('a short session ends early and can be carried on', async () => {
    const d = device();
    while (await d.solve({ short: true }));
    const n = d.attempts.length;
    expect(await d.daily.today()).toMatchObject({ finished: true, short: true });
    expect(await d.solve({ short: false })).toBeDefined();
    expect(await d.daily.today()).toMatchObject({ finished: false, done: n + 1 });
  });

  it('eases off after two misses and never sends own-game ids to the bank', async () => {
    const d = device();
    d.attempts.push({ puzzleId: 'g:chesscom:abc:12', at: NOW - DAY, puzzleRating: 1500, themes: [], solved: true, assisted: false, timeMs: 1, rated: false, puzzle: puzzle('g:chesscom:abc:12'), source: 'games' });
    await d.solve({ short: false });
    await d.solve({ short: false }, false);
    const before = d.queries.at(-1)!;
    await d.solve({ short: false }, false);
    await d.solve({ short: false });
    const after = d.queries.at(-1)!;
    expect(before.minRating - after.minRating).toBe(100);
    expect(after.exclude!.some((id) => id.startsWith('g:'))).toBe(false);
    expect(recentBankIds(d.attempts)[0]).toBe(d.attempts.at(-1)!.puzzleId);
  });
});

it('reviews only your newest unreviewed games', () => {
  const g = (id: string, daysAgo: number, o: Partial<Game> = {}) => ({ id, playedAt: NOW - daysAgo * DAY, myColor: 'w', plyCount: 60, ...o }) as Game;
  const games = [g('a', 1), g('b', 2, { analysedAt: 1 }), g('c', 3), g('d', 4), g('e', 5), g('short', 0, { plyCount: 4 }), g('theirs', 0, { myColor: undefined }), g('old', 30)];
  expect(gamesToReview(games, NOW).map((x) => x.id)).toEqual(['a', 'c', 'd']);
});
