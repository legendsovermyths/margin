import { describe, expect, it } from 'vitest';
import type { TipId } from '../explain/tips';
import { GRADED, type GameSummary, type Slip } from '../pipeline/passes/summary';
import { openingRecords, patternsOf } from './patterns';
import { fisher } from '../play/chance';

let id = 0;
const game = (playedAt: number, slips: (TipId | [TipId, Partial<Slip>])[], o: Partial<GameSummary> = {}): GameSummary =>
  ({
    gameId: `g${id++}`,
    playedAt,
    myColor: 'w',
    result: '1-0',
    graded: GRADED,
    accuracy: { w: 70, b: 60 },
    leftBookAtPly: 6,
    fastErrors: { w: 0, b: 0 },
    timeTroubleErrors: { w: 0, b: 0 },
    groups: { w: { finer: 0, habit: 0, credit: 1 }, b: { finer: 0, habit: 0, credit: 9 } },
    slips: slips.map((s, ply) => {
      const [tip, extra] = typeof s === 'string' ? [s, {}] : s;
      return { ply, color: 'w', tip, lost: 20, phase: 'middlegame', ...extra };
    }),
    ...o,
  }) as GameSummary;

describe('patterns', () => {
  it('waits for enough games', () => {
    expect(patternsOf([1, 2, 3, 4].map((t) => game(t, ['free-pieces'])))).toMatchObject({ games: 4, needed: 5, costs: [] });
  });

  it('names what costs most, only when it keeps coming back, and only your own', () => {
    const p = patternsOf([
      ...[1, 2, 3].map((t) => game(t, ['free-pieces', ['their-checks', { color: 'b', lost: 90 }]])),
      game(4, [['checks-first', { lost: 99 }]]),
      game(5, [['checks-first', { lost: 99 }]]),
      game(6, []),
    ]);
    expect(p.costs.map((c) => [c.tip, c.games, c.of])).toEqual([['free-pieces', 3, 6]]);
    expect(p.finds).toBe(6);
  });

  it('shows the costliest example first', () => {
    const games = [game(1, ['free-pieces']), game(2, [['free-pieces', { lost: 60 }]]), game(3, ['free-pieces']), game(4, []), game(5, [])];
    expect(patternsOf(games).costs[0]!.examples[0]!.gameId).toBe(games[1]!.gameId);
  });

  it('calls a change a change only when chance rarely would', () => {
    const run = (early: number, late: number) => Array.from({ length: 20 }, (_, i) => game(i, (i < 10 ? i < early : i - 10 < late) ? ['what-attacks'] : []));
    expect(patternsOf(run(8, 1)).fading.map((p) => p.tip)).toEqual(['what-attacks']);
    expect(patternsOf(run(8, 1)).costs).toEqual([]);
    expect(patternsOf(run(5, 3)).fading).toEqual([]);
    expect(patternsOf(run(1, 8)).costs[0]!.trend).toBe('more');
    expect(fisher(5, 5, 0, 5)).toBeCloseTo(1 / 252, 6);
  });

  it('sees no trend between games graded by different rules, and offers the older ones for an update', () => {
    const mixed = Array.from({ length: 16 }, (_, t) => game(t, t >= 8 ? ['what-attacks'] : t === 0 ? ['what-attacks'] : [], t < 8 ? { graded: 'older' } : {}));
    expect(patternsOf(mixed).costs[0]!.trend).toBeUndefined();
    expect(patternsOf(mixed).outdated).toHaveLength(8);
    expect(patternsOf(mixed.map((g) => ({ ...g, graded: GRADED }))).costs[0]!.trend).toBe('more');
  });

  it('keeps finer points apart from mistakes', () => {
    const p = patternsOf([1, 2, 3, 4, 5].map((t) => game(t, [['bring-out', { finer: true }]])));
    expect(p.costs).toEqual([]);
    expect(p.next?.tip).toBe('bring-out');
  });

  it('counts reviews by an older version instead of misreading them', () => {
    const old = { ...game(9, []), slips: undefined } as unknown as GameSummary;
    expect(patternsOf([old]).outdated).toEqual([old.gameId]);
  });

  it('repeats what you said about your mistakes, once you have said it often enough', () => {
    const games = [1, 2, 3, 4, 5].map((t) => game(t, []));
    expect(patternsOf(games, ['unseen', 'unseen', 'time', undefined, 'unseen', 'guessed']).facts).toEqual(["Asked what happened, you said “didn't see it” 3 times out of 5."]);
    expect(patternsOf(games, ['unseen', 'unseen']).facts).toEqual([]);
  });
});

describe('opening records', () => {
  it('counts each side separately and puts variations together', () => {
    const italian = (o: Partial<GameSummary>) => game(1, [], { opening: 'Italian Game: Two Knights Defense', ...o });
    const r = openingRecords([italian({}), italian({ opening: 'Italian Game', result: '0-1', leftBookAtPly: 9 }), italian({ myColor: 'b', result: '0-1' }), italian({ result: '*' })]);
    expect(r).toEqual([
      { name: 'Italian Game', color: 'w', won: 1, drawn: 0, lost: 1, games: 2, accuracy: 70, leavesOn: 4 },
      { name: 'Italian Game', color: 'b', won: 1, drawn: 0, lost: 0, games: 1, accuracy: 60, leavesOn: 4 },
    ]);
  });
});
