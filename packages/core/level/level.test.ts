import { describe, expect, it } from 'vitest';
import type { Classification } from '../classify/classify';
import type { EngineEval, MoveClass } from '../types';
import { applyLevel, goodMoves, peersFor, type LevelInput } from './level';
import { levelFor, readLevel } from './rating';

const move = (cls: MoveClass, extra: Partial<Classification> = {}): Classification => ({ cls, loss: 0.07, gradeLoss: 0.12, bestWin: 60, afterWin: 48, isTopMove: false, reasons: [], ...extra });
const at = (share: number, extra: Partial<LevelInput> = {}): LevelInput => ({
  rating: 1040,
  strict: false,
  isGood: false,
  peers: { share, played: 0.2 },
  stake: { concrete: false, bestGain: 0, freePiece: false },
  ...extra,
});
const concrete = { concrete: true, bestGain: 3, freePiece: false };

describe('judging a move by the player’s level', () => {
  it('lets off a mistake few similar players avoid, unless its cost can be pointed at', () => {
    expect(applyLevel(move('mistake'), at(0.1))).toMatchObject({ cls: 'good', was: 'mistake', group: 'finer' });
    expect(applyLevel(move('mistake'), at(0.3))).toMatchObject({ cls: 'mistake', group: 'work' });
    expect(applyLevel(move('mistake'), at(0.1, { stake: concrete }))).toMatchObject({ cls: 'mistake', group: 'work' });
  });
  it('never calls a costly move good, whatever the level', () => {
    const rare = (loss: number, extra: Partial<Classification> = {}) => applyLevel(move('mistake', { loss, ...extra }), at(0.01));
    expect(rare(0.09)).toMatchObject({ cls: 'inaccuracy', was: 'mistake', group: 'work' });
    expect(rare(0.17)).toMatchObject({ cls: 'mistake', group: 'work' });
    // Both searches have to say it was costly.
    expect(rare(0.09, { secondLoss: 0.03 })).toMatchObject({ cls: 'good', group: 'finer' });
    expect(rare(0.17, { secondLoss: 0.09 })).toMatchObject({ cls: 'inaccuracy' });
    expect(rare(0.06)).toMatchObject({ cls: 'good', group: 'finer' });
  });
  it('counts a mistake when most would play something far better, though few find the best move', () => {
    // 9...c5 in a real game: 1% would find Qe5, but 70% castle, which is far better too.
    expect(applyLevel(move('mistake'), at(0.01, { peers: { share: 0.01, played: 0.13, better: 0.71 } }))).toMatchObject({ cls: 'mistake', group: 'work' });
    expect(applyLevel(move('miss'), at(0.01, { stake: concrete, peers: { share: 0.01, played: 0.13, better: 0.71 } }))).toMatchObject({ cls: 'miss', group: 'work' });
    expect(applyLevel(move('mistake'), at(0.01, { peers: { share: 0.01, played: 0.13, better: 0.1 } }))).toMatchObject({ cls: 'good', was: 'mistake' });
    // A small inaccuracy stays quiet at this level.
    expect(applyLevel(move('inaccuracy'), at(0.01, { peers: { share: 0.01, played: 0.13, better: 0.71 } }))).toMatchObject({ cls: 'good', group: 'finer' });
  });
  it('counts a stronger player’s inaccuracies, and a weaker one’s only when a piece was there', () => {
    expect(applyLevel(move('inaccuracy'), at(0.5))).toMatchObject({ cls: 'good', group: 'finer' });
    expect(applyLevel(move('inaccuracy'), at(0.5, { stake: concrete }))).toMatchObject({ cls: 'inaccuracy' });
    expect(applyLevel(move('inaccuracy'), at(0.5, { rating: 1900 }))).toMatchObject({ cls: 'inaccuracy' });
  });
  it('never lets a move off because the engine showed only some of the good ones', () => {
    expect(applyLevel(move('mistake'), at(0.1, { peers: { share: 0.1, played: 0, atLeast: true } }))).toMatchObject({ cls: 'mistake' });
  });
  it('grades a miss of nothing concrete by what it cost', () => {
    expect(applyLevel(move('miss'), at(0.6))).toMatchObject({ cls: 'mistake' });
    expect(applyLevel(move('miss', { gradeLoss: 0.07 }), at(0.6))).toMatchObject({ cls: 'good', was: 'inaccuracy' });
  });
  it('lets nothing off when strict', () => {
    expect(applyLevel(move('mistake'), at(0.01, { strict: true }))).toMatchObject({ cls: 'mistake', group: 'work' });
  });
  it('keeps awards for moves that are hard to find', () => {
    const only = move('great', { loss: 0, gradeLoss: 0, isTopMove: true });
    expect(applyLevel(only, at(0.9, { isGood: true }))).toMatchObject({ cls: 'best' });
    expect(applyLevel(only, at(0.2, { isGood: true }))).toMatchObject({ cls: 'great', group: 'credit' });
    const sac = move('brilliant', { loss: 0.01, gradeLoss: 0.01 });
    expect(applyLevel(sac, at(0.6, { isGood: true }))).toMatchObject({ cls: 'excellent' });
    expect(applyLevel(sac, at(0.1, { isGood: true }))).toMatchObject({ cls: 'brilliant' });
  });
  it('gives credit only for a good move, in a game still being played for', () => {
    const best = move('best', { loss: 0, gradeLoss: 0, isTopMove: true });
    expect(applyLevel(best, at(0.3, { isGood: true })).group).toBe('credit');
    expect(applyLevel(best, at(0.6, { isGood: true })).group).toBeUndefined();
    expect(applyLevel({ ...best, bestWin: 99 }, at(0.3, { isGood: true })).group).toBeUndefined();
    expect(applyLevel(move('excellent', { loss: 0.036, gradeLoss: 0.015 }), at(0)).group).toBeUndefined();
  });
  it('mentions a free piece or a mate in two passed up in a won game, but not a slower long mate', () => {
    const won = { loss: 0.01, gradeLoss: 0.01, bestWin: 98, afterWin: 97 };
    expect(applyLevel(move('excellent', won), at(0.8, { stake: { concrete: true, bestGain: 5, freePiece: true } })).group).toBe('habit');
    expect(applyLevel(move('excellent', { ...won, reasons: ['SLOWER_MATE 2->4'] }), at(0.8, { stake: concrete })).group).toBe('habit');
    expect(applyLevel(move('excellent', { ...won, reasons: ['SLOWER_MATE 5->6'] }), at(0.8, { stake: concrete })).group).toBeUndefined();
  });
});

describe('what counts as a good move', () => {
  const ev = (...cps: number[]): EngineEval => ({ engine: 's', version: '19', limits: {}, multipv: 3, depth: 20, lines: cps.map((cpWhite, i) => ({ rank: i + 1, cpWhite, pvUci: [['e2e4', 'd2d4', 'a2a3'][i]!] })) });
  it('finds who would play something much better than the move played', () => {
    const probs = { e7e5: 0.0109, e8c8: 0.7039, e7c5: 0.004, c7c5: 0.1286 };
    const before: EngineEval = { ...ev(), lines: ([[85, 'e7e5'], [182, 'e8c8'], [195, 'e7c5']] as const).map(([cpWhite, u], i) => ({ rank: i + 1, cpWhite, pvUci: [u] })) };
    expect(peersFor(probs, before, 'b', 'c7c5', false, 33, 18).better).toBeCloseTo(0.7188);
    // Against a move that is nearly as good, none of them is.
    expect(peersFor(probs, before, 'b', 'c7c5', false, 33, 35).better).toBeUndefined();
  });
  it('adds up every move within two points, and says when there may be more', () => {
    const probs = { e2e4: 0.5, d2d4: 0.3, a2a3: 0.01, h2h4: 0.02 };
    expect(peersFor(probs, ev(30, 25, -80), 'w', 'h2h4', false, 20)).toEqual({ share: 0.8, played: 0.02 });
    expect(peersFor(probs, ev(30, 25, 20), 'w', 'h2h4', false, 20)).toMatchObject({ atLeast: true });
    expect(goodMoves(ev(30, 25, 20), 'w', 3).complete).toBe(true);
  });
});

describe('levels', () => {
  const g = { source: 'chesscom' as const, white: { name: 'a', rating: 550 }, black: { name: 'b', rating: 1200 }, myColor: 'w' as const, headers: {} };
  it('puts chess.com ratings on the Lichess scale, and leaves Lichess ones alone', () => {
    expect(levelFor(g, 'w', 'auto')).toBe(1037);
    expect(levelFor({ ...g, source: 'pgn' }, 'w', 'auto')).toBe(550);
    expect(levelFor({ ...g, source: 'pgn', headers: { Site: 'Chess.com' } }, 'w', 'auto')).toBe(1037);
  });
  it('applies a chosen level to the owner, not their opponent', () => {
    expect(levelFor(g, 'w', 1000)).toBe(1400);
    expect(levelFor(g, 'b', 1000)).toBe(1562);
  });
  it('reads settings from before levels', () => {
    expect(readLevel(undefined, false)).toBe('strict');
    expect(readLevel(undefined, true)).toBe('auto');
    expect(readLevel(800)).toBe(800);
    expect(readLevel('nonsense')).toBe('auto');
  });
});
