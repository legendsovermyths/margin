import { describe, expect, it, vi } from 'vitest';
import type { GameSummary } from '@margin/core/pipeline/passes';
import type { Milestone } from '@margin/core/journey/milestones';
import type { RatedGame } from '@margin/core/journey/ratings';
import type { Game, Ply } from '@margin/core/types';
import { backfillPlay, type PlayedHow } from './backfill';
import { newsOf, puzzlesLine } from './journey';
import { dayKey, type DayPlan } from '@margin/core/trainer/daily';
import { playOnPositions, sparringElo } from './playOn';
import { changeText, weekLines } from './words';

const ply = (i: number, san = 'Nf3') => ({ color: i % 2 ? 'b' : 'w', moveNumber: (i >> 1) + 1, san, uci: 'g1f3', fenAfter: '4k3/8/8/8/8/8/8/4K3 w - - 0 1' }) as unknown as Ply;
const plies = (n: number, last?: string) => Array.from({ length: n }, (_, i) => ply(i, i === n - 1 ? last : undefined));
const summary = (gameId: string, over: Partial<GameSummary> = {}) => ({ gameId, playedAt: 1, myColor: 'w', result: '0-1', ...over }) as GameSummary;

describe('backfillPlay', () => {
  it('completes older reviews from what they stored, once, and leaves the rest alone', async () => {
    const save = vi.fn(async (_: PlayedHow[]) => {});
    const pass = vi.fn(async (id: string, p: string) => (p === 'winprob' && id !== 'bare' ? { winsWhite: [50, 60, 90, 40, 10] } : undefined));
    const deps = { summaries: async () => [summary('old'), summary('bare'), summary('new', { play: {} as GameSummary['play'] })], plies: async () => plies(4), pass, save };
    expect(await backfillPlay(deps)).toBe(1);
    expect(save.mock.calls[0]![0]).toMatchObject([{ gameId: 'old', play: { high: 90, low: 40, final: 10 } }]);
    pass.mockClear();
    await backfillPlay({ ...deps, summaries: async () => [summary('bare')] });
    expect(pass).not.toHaveBeenCalled();
  });

  it('looks again when reviews arrive while it runs', async () => {
    const rows = [summary('first')];
    const done: string[] = [];
    let later: Promise<number> | undefined;
    const deps = {
      summaries: async () => rows.filter((r) => !done.includes(r.gameId)),
      plies: async () => plies(4),
      pass: async (_: string, p: string) => (p === 'winprob' ? { winsWhite: [50, 60, 90, 40, 10] } : undefined),
      save: async (batch: PlayedHow[]) => {
        done.push(...batch.map((s) => s.gameId));
        if (later) return;
        rows.push(summary('second'));
        later = backfillPlay(deps);
      },
    };
    expect(await backfillPlay(deps)).toBe(2);
    expect(done).toEqual(['first', 'second']);
  });
});

describe('playOnPositions', () => {
  const game = { id: 'g', playedAt: 1, white: { name: 'me' }, black: { name: 'them' } } as Game;
  const find = (wins: number[], over: Partial<GameSummary> = {}, last?: string) =>
    playOnPositions({
      games: [game],
      summaries: [summary('g', { play: { high: Math.max(...wins), low: 0, final: wins.at(-1)! } as GameSummary['play'], ...over })],
      plies: async () => plies(wins.length - 1, last),
      winprob: async () => ({ winsWhite: wins }) as never,
    });
  const run = (n: number, x: number) => Array.from({ length: n }, () => x);
  const slipped = [...run(21, 90), ...run(20, 20)];

  it('starts from your last winning move before it slipped', async () => {
    expect(await find(slipped)).toMatchObject([{ gameId: 'g', ply: 20, opponent: 'them', chances: 90 }]);
  });

  it('leaves out games you won, and games never won', async () => {
    expect(await find(slipped, { result: '1-0' })).toEqual([]);
    expect(await find(run(41, 60))).toEqual([]);
  });

  it('starts from the end of a game resigned while winning, but not from mate', async () => {
    expect(await find(run(41, 92))).toMatchObject([{ ply: 40 }]);
    expect(await find(run(41, 92), {}, 'Qh4#')).toEqual([]);
  });
});

it('sparringElo picks the nearest strength Stockfish can play', () => {
  expect(sparringElo(620, [1320, 1500, null])).toBe(1320);
  expect(sparringElo(1450, [1320, 1500, null])).toBe(1500);
  expect(sparringElo(620, [null])).toBeNull();
});

it('says from when the puzzles follow a new focus', () => {
  const now = Date.UTC(2026, 11, 23, 9);
  const today = (over: Partial<DayPlan>) => ({ at: now, value: { day: dayKey(now), focus: 'pin', ...over } as DayPlan });
  expect(puzzlesLine('finish', today({ started: true }), now)).toMatch(/^From tomorrow, /);
  expect(puzzlesLine('finish', today({}), now)).toMatch(/^Your daily puzzles include /);
  expect(puzzlesLine('finish', today({ started: true, focus: 'mateIn2' }), now)).toMatch(/^Your daily puzzles include /);
});

it('newsOf gives a game its rating change and its weightiest milestone', () => {
  const rated = [
    { gameId: 'a', rating: 634, change: 8 },
    { gameId: 'b', rating: 400 },
    { gameId: 'c', rating: 617, change: -8 },
  ] as RatedGame[];
  const all = [
    { gameId: 'a', weight: 2, short: 'your 50th game' },
    { gameId: 'a', weight: 8, short: 'your highest rapid rating yet' },
  ] as Milestone[];
  expect(newsOf({ rated, all }, 'a')).toEqual({ rating: '+8, now 634', line: 'Your highest rapid rating yet.' });
  expect(newsOf({ rated, all }, 'b')).toEqual({ rating: 'Now 400' });
  expect(newsOf({ rated, all }, 'c')).toEqual({ rating: '−8, now 617' });
  expect(newsOf({ rated, all }, 'd')).toEqual({});
});

it('puts the week into words', () => {
  const week = { games: 3, won: 1, drawn: 0, lost: 2, ratings: [{ timeClass: 'rapid', from: 626, to: 617 }], accuracy: { value: 62.3, before: 66.8 } } as unknown as Parameters<typeof weekLines>[0];
  expect(weekLines(week).map((l) => [l.label, l.text])).toEqual([
    ['Games', '3: 1 won, 2 lost'],
    ['Rapid', '626 to 617 (−9)'],
    ['Accuracy', '62.3, 4.5 below the weeks before'],
  ]);
  expect(changeText(1, 1)).toBe('+1 in 1 day');
});
