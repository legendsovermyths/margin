import { describe, expect, it } from 'vitest';
import type { GameSummary } from '../pipeline/passes';
import type { Game } from '../types';
import { blindSpotLine, blindSpots, focusTrend, weekStart, weeklyFocus } from './focus';
import { DEFAULT_RATING } from './glicko2';
import { rangeFor, recentGameRating, trainingLevel } from './level';
import { rankOwnPuzzles } from './ownPuzzles';
import { chesscomToPuzzle, type Attempt, type Puzzle } from './puzzles';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 23, 9, 0).getTime();

const game = (daysAgo: number, missed: object, allowed: object = {}) =>
  ({ gameId: `g${daysAgo}`, playedAt: NOW - daysAgo * DAY, myColor: 'w', missedMotifs: { w: missed, b: { skewer: 9 } }, allowedMotifs: { w: allowed, b: {} } }) as unknown as GameSummary;
const attempt = (at: number, focus?: string, o: Partial<Attempt> = {}): Attempt & { source: string } => ({
  puzzleId: `${at}`, at, puzzleRating: 1500, themes: [], solved: true, assisted: false, timeMs: 1, rated: true, source: 'bank',
  ...(focus ? { daily: { day: 'x', slot: 'focus' as const, focus } } : {}), ...o,
});

describe('weekly focus', () => {
  it('is what you miss in your own games, not what your opponents miss', () => {
    expect(weeklyFocus([game(1, { pin: 2 }), game(2, { pin: 1, fork: 1 })], [], NOW)).toBe('pin');
  });
  it('recent games count for more', () => {
    expect(weeklyFocus([game(1, { fork: 1 }), game(80, { pin: 1 }), game(81, { pin: 1 })], [], NOW)).toBe('fork');
  });
  it('stays the same all week once training has begun', () => {
    expect(weeklyFocus([game(1, { pin: 3 })], [attempt(weekStart(NOW) + 1, 'fork')], NOW)).toBe('fork');
  });
  it('moves on from last week’s when something else is close', () => {
    const last = attempt(weekStart(NOW) - DAY, 'pin');
    expect(weeklyFocus([game(1, { pin: 1 }), game(2, { fork: 1 })], [last], NOW)).toBe('fork');
  });
  it('uses puzzle results when there are no games', () => {
    const xs = [...Array.from({ length: 12 }, (_, i) => attempt(i, undefined, { themes: ['deflection'], solved: false })), ...Array.from({ length: 12 }, (_, i) => attempt(100 + i, undefined, { themes: ['fork'] }))];
    expect(weeklyFocus([], xs, NOW)).toBe('deflection');
  });
  it('compares equal numbers of games, and says nothing on too few', () => {
    const games = Array.from({ length: 24 }, (_, i) => game(i, i < 12 ? {} : { pin: 1 }));
    expect(focusTrend(games, 'pin')).toEqual({ recent: 0, before: 12, games: 12 });
    expect(focusTrend(games.slice(0, 19), 'pin')).toBeUndefined();
  });
});

describe('blind spots', () => {
  const pins = Array.from({ length: 10 }, (_, i) => attempt(i, undefined, { themes: ['pin'], solved: i < 8 }));
  it('puts puzzles and games side by side, costliest first', () => {
    const spots = blindSpots([game(1, { pin: 2, fork: 1 }), game(2, { pin: 1 }, { fork: 1 })], pins, NOW);
    expect(spots.map((s) => s.theme)).toEqual(['pin', 'fork']);
    expect(spots[0]).toMatchObject({ puzzles: { solved: 8, attempts: 10 }, inGames: { missed: 3, allowed: 0 } });
    expect(spots[1]).toMatchObject({ puzzles: undefined, inGames: { missed: 1, allowed: 1 } });
  });
  it('leads with a tactic you know in puzzles but miss in games', () => {
    const games = [game(1, { hanging: 4, pin: 2 }), game(2, { pin: 1 })];
    expect(blindSpotLine(blindSpots(games, pins, NOW), 2)).toBe('You solve 80% of pins in puzzles, but missed 3 in your last 2 games.');
    expect(blindSpotLine(blindSpots(games, [], NOW), 2)).toBe('You missed 4 hanging pieces in your last 2 games.');
    expect(blindSpotLine(blindSpots([], pins, NOW), 0)).toBeUndefined();
  });
});

describe('training level', () => {
  const rated = (daysAgo: number, timeClass: Game['timeClass'], rating: number, o: Partial<Game> = {}) =>
    ({ source: 'chesscom', myColor: 'b', timeClass, playedAt: NOW - daysAgo * DAY, white: { name: 'x', rating: 2500 }, black: { name: 'me', rating }, ...o }) as Game;

  it('takes the middle of recent games in the time control you play most', () => {
    const games = [rated(1, 'blitz', 900), rated(2, 'rapid', 1200), rated(3, 'rapid', 1210), rated(4, 'rapid', 800), rated(5, 'daily', 1900), rated(200, 'rapid', 100)];
    expect(recentGameRating(games, NOW)).toEqual({ rating: 1200, timeClass: 'rapid', games: 3 });
  });
  it('ignores casual games, other sites, and uses bullet only as a last resort', () => {
    expect(recentGameRating([rated(1, 'rapid', 1200, { rated: false }), rated(1, 'rapid', 1200, { source: 'pgn' })], NOW)).toBeUndefined();
    expect(recentGameRating([rated(1, 'bullet', 1000)], NOW)?.rating).toBe(1000);
  });
  it('never asks for puzzles outside the set, even after a run of misses', () => {
    expect(rangeFor(150, 0.8, 400)[0]).toBeGreaterThanOrEqual(0);
    expect(rangeFor(3600, 0.55, 60)[1]).toBeLessThan(3000);
  });
  it('games place a new player; puzzles take over as they add up', () => {
    const g = { rating: 2000, timeClass: 'rapid' as const, games: 10 };
    const target = chesscomToPuzzle(2000);
    const fresh = trainingLevel(DEFAULT_RATING, g);
    expect(target - fresh).toBeLessThan(fresh - 1500);
    expect(trainingLevel({ rating: 1500, rd: 50, vol: 0.06 }, g)).toBeLessThan(1540);
    expect(trainingLevel({ rating: 1700, rd: 80, vol: 0.06 })).toBe(1700);
  });
});

describe('your own positions', () => {
  const own = (id: string, gameId: string, daysAgo: number, loss = 20, themes: string[] = []) => ({ id, themes, source: { gameId, ply: 1, played: 'e4', playedAt: NOW - daysAgo * DAY, loss } }) as unknown as Puzzle;
  const rank = (pool: Puzzle[], attempts: (Attempt & { puzzle?: Puzzle })[] = []) => rankOwnPuzzles(pool, attempts, { now: NOW, focus: 'pin', today: 'd' }).map((p) => p.id);

  it('recent and costly mistakes lead', () => {
    expect(rank([own('old', 'a', 60), own('new', 'b', 1), own('new-big', 'c', 1, 60)])).toEqual(['new-big', 'new', 'old']);
  });
  it('leaves out ones tried lately and spreads a session over games', () => {
    const [a1, a2, b, c] = [own('a1', 'a', 1), own('a2', 'a', 1), own('b', 'b', 5), own('c', 'c', 1)];
    const tried: Attempt & { puzzle?: Puzzle } = { ...attempt(NOW - 1000), puzzleId: 'a1', puzzle: a1, daily: { day: 'd', slot: 'game', focus: 'pin' } };
    expect(rank([a1, a2, b, c], [tried])).toEqual(['c', 'b', 'a2']);
  });
});
