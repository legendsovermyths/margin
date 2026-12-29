import { describe, expect, it } from 'vitest';
import type { OwnGame } from '../journey/ratings';
import type { GameSummary } from '../pipeline/passes/summary';
import type { Ply } from '../types';
import { measuresOf } from './measures';
import { playFacts, rangeOf } from './play';
import { statsOf } from './stats';
import { peersAt, styleOf } from './traits';

const ply = (i: number, o: Partial<Ply> = {}): Ply => ({ color: i % 2 ? 'b' : 'w', moveNumber: (i >> 1) + 1, uci: 'e2e4', isCheck: false, isCapture: false, isCastle: false, fenAfter: 'rnbqkbnr/8/8/8/8/8/8/RNBQKBNR w - - 0 1', clockMs: 100_000 - i * 1000, timeSpentMs: 2000, ...o }) as Ply;

describe('how a game was played', () => {
  it('sees each side’s own best and worst, and whether it got back from losing', () => {
    const p = playFacts([0, 1, 2, 3].map((i) => ply(i)), [50, 90, 10, 60, 0])!;
    expect(rangeOf(p, 'w')).toEqual({ high: 90, low: 10, final: 0 });
    expect(rangeOf(p, 'b')).toEqual({ high: 90, low: 10, final: 100 });
    expect(p.w.back).toBe(true);
    expect(playFacts([0, 1].map((i) => ply(i)), [50, 60, 40])!.w.back).toBeUndefined();
    expect(playFacts([0].map((i) => ply(i)), [50])).toBeUndefined();
  });
  it('counts moves into the other half from each side’s own view', () => {
    const p = playFacts([ply(0, { uci: 'd4e5' }), ply(1, { uci: 'e7e5' }), ply(2, { uci: 'a2a4' }), ply(3, { uci: 'e5e4' })], [50, 50, 50, 50, 50])!;
    expect([p.w.forward, p.b.forward]).toEqual([1, 1]);
  });
  it('measures only what the game had an occasion for', () => {
    const play = playFacts([0, 1, 2, 3].map((i) => ply(i)), [50, 90, 60, 60, 55])!;
    const m = measuresOf({ myColor: 'w', result: '0-1', termination: 'won by resignation', timeClass: 'rapid', play, accuracyByPhase: { opening: { w: 80, b: 1 }, middlegame: { w: undefined, b: 1 }, endgame: { w: undefined, b: 1 } } });
    expect(m).toEqual({ finish: 0, resignEarly: 1, opening: 80 });
  });
});

/** `n` reviewed games of one player at 620, all alike but for `o`. */
function library(n: number, o: (i: number) => { won?: boolean; castled?: number; hour?: number; opening?: string }): { games: OwnGame[]; summaries: GameSummary[] } {
  const at = (i: number) => new Date(2026, 0, 1 + i, o(i).hour ?? 12).getTime();
  const side = (castled?: number) => ({ moves: 30, avgMs: 9000, leftMs: 1000, checks: 3, captures: 5, forward: 10, ...(castled ? { castled } : {}) });
  return {
    games: Array.from({ length: n }, (_, i) => ({ id: `g${i}`, source: 'chesscom', timeClass: 'rapid', rated: true, myColor: 'w', playedAt: at(i), white: { name: 'me', rating: 620 }, black: { name: 'x', rating: 620 }, result: o(i).won ? '1-0' : '0-1', termination: 'won by checkmate' })),
    summaries: Array.from({ length: n }, (_, i) => ({
      gameId: `g${i}`, playedAt: at(i), timeClass: 'rapid', result: o(i).won ? '1-0' : '0-1', myColor: 'w', plyCount: 60, accuracy: { w: 70, b: 70 }, opening: o(i).opening ?? 'Italian Game',
      accuracyByPhase: { opening: { w: 71, b: 70 }, middlegame: { w: 62, b: 70 }, endgame: { w: 76, b: 70 } }, missedMotifs: { w: { fork: 1 }, b: {} }, allowedMotifs: { w: {}, b: {} },
      play: { high: 60, low: 40, final: 50, w: side(o(i).castled), b: side(), piecesAt20: 8 },
    })) as unknown as GameSummary[],
  };
}

describe('how you play', () => {
  it('calls something a trait only when it is far from what players at that level do', () => {
    const l = library(40, (i) => ({ won: i % 2 === 0, castled: 6 }));
    const s = styleOf(l.games, l.summaries, 'rapid', () => 600_000)!;
    const t = (id: string) => s.traits.find((x) => x.id === id)!;
    expect(t('castleEarly')).toMatchObject({ value: '100%', verdict: 'more' });
    expect(t('opening').verdict).toBe('usual');
    expect(t('opening').text).toBeUndefined();
    expect(s.headline).toContain('get your king safe early');
  });
  it('says so when nothing stands out, and nothing at all from too few games', () => {
    const like = peersAt('rapid', 1093, 'castleEarly')!.mean;
    const l = library(40, (i) => ({ won: i % 2 === 0, castled: i < Math.round(40 * like) ? 6 : undefined }));
    expect(styleOf(l.games, l.summaries, 'rapid', () => 612_000)!.headline).toMatch(/^You play much like others/);
    const few = library(9, () => ({}));
    expect(styleOf(few.games, few.summaries, 'rapid', () => undefined)).toBeUndefined();
  });
  it('has no opinion about levels nobody measured', () => {
    expect(peersAt('rapid', 300, 'finish')).toBeUndefined();
    expect(peersAt('unknown', 1200, 'finish')).toBeUndefined();
    expect(peersAt('rapid', 1100, 'finish')!.mean).toBeGreaterThan(peersAt('rapid', 1000, 'finish')!.mean);
  });
});

describe('statistics', () => {
  const stats = (l: ReturnType<typeof library>) => statsOf({ ...l, rated: [], now: Date.UTC(2027, 0, 1) }, { timeClass: 'rapid' });
  it('remarks on a difference only when chance would rarely make it', () => {
    const night = (win: (i: number) => boolean) => stats(library(60, (i) => ({ hour: i % 2 ? 23 : 12, won: win(i) }))).groups.find((g) => g.id === 'hour')!;
    expect(night((i) => i % 2 === 0).note).toMatch(/^Afternoon: you win 100%, against 0% otherwise/);
    // 60% against 40% over 30 games each is what luck looks like.
    expect(night((i) => (i % 2 ? i % 10 < 4 : i % 10 < 6)).note).toBeUndefined();
  });
  it('splits openings by family and colour, and honours the filter', () => {
    const l = library(12, (i) => ({ won: true, opening: i % 3 ? 'Italian Game: Two Knights' : 'Vienna Game' }));
    expect(stats(l).groups.find((g) => g.id === 'opening')!.rows.map((r) => [r.label, r.games])).toEqual([['Italian Game, White', 8], ['Vienna Game, White', 4]]);
    expect(statsOf({ ...l, rated: [], now: l.games.at(-1)!.playedAt }, { days: 3 }).games).toBe(4);
    expect(stats(l).counts.find((c) => c.id === 'missed')!.rows).toEqual([{ label: 'Forks', count: 12 }]);
  });
});
