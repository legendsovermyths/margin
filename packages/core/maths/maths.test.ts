import { describe, expect, it } from 'vitest';
import { aggregateAccuracy, gameAccuracy, moveAccuracy, volatilityWeights, windowSize } from './accuracy';
import { harmonicMean, stdDev } from './stats';
import { formatEval, forSide, lineWinWhite, winPctFromCp } from './winprob';

describe('win%', () => {
  it('is 50 at equality and symmetric', () => {
    expect(winPctFromCp(0)).toBe(50);
    for (const cp of [35, 120, 400, 999]) expect(winPctFromCp(cp) + winPctFromCp(-cp)).toBeCloseTo(100, 10);
  });
  it('matches the logistic curve at known points', () => {
    // 50 + 50·(2/(1+e^(−0.00368208·100)) − 1)
    expect(winPctFromCp(100)).toBeCloseTo(59.1, 1);
    expect(winPctFromCp(300)).toBeCloseTo(75.1, 1);
    expect(winPctFromCp(-300)).toBeCloseTo(24.9, 1);
  });
  it('clamps beyond ±1000cp', () => {
    expect(winPctFromCp(5000)).toBe(winPctFromCp(1000));
    expect(winPctFromCp(-5000)).toBe(winPctFromCp(-1000));
  });
  it('treats mate as decisive', () => {
    expect(lineWinWhite({ rank: 1, mateWhite: 3, pvUci: [] })).toBe(100);
    expect(lineWinWhite({ rank: 1, mateWhite: -1, pvUci: [] })).toBe(0);
    expect(forSide(70, 'b')).toBe(30);
  });
  it('formats evaluations', () => {
    expect(formatEval({ rank: 1, cpWhite: 142, pvUci: [] })).toBe('+1.4');
    expect(formatEval({ rank: 1, cpWhite: -30, pvUci: [] })).toBe('−0.3');
    expect(formatEval({ rank: 1, cpWhite: 3, pvUci: [] })).toBe('0.0');
    expect(formatEval({ rank: 1, mateWhite: 3, pvUci: [] })).toBe('#3');
    expect(formatEval({ rank: 1, mateWhite: -2, pvUci: [] })).toBe('#−2');
  });
});

describe('move accuracy', () => {
  it('is 100 when win% does not drop', () => {
    expect(moveAccuracy(50, 50)).toBe(100);
    expect(moveAccuracy(40, 60)).toBe(100);
  });
  it('follows the decay curve', () => {
    expect(moveAccuracy(60, 50)).toBeCloseTo(103.1668 * Math.exp(-0.4354) - 2.1669, 6);
    expect(moveAccuracy(80, 30)).toBeCloseTo(103.1668 * Math.exp(-0.04354 * 50) - 2.1669, 6);
  });
  it('is clamped to 0..100 and monotonic', () => {
    expect(moveAccuracy(100, 0)).toBe(0);
    let prev = 101;
    for (let d = 0; d <= 100; d += 5) {
      const a = moveAccuracy(100, 100 - d);
      expect(a).toBeLessThanOrEqual(prev);
      expect(a).toBeGreaterThanOrEqual(0);
      prev = a;
    }
  });
});

describe('game accuracy', () => {
  it('uses window size clamp(n/10, 2, 8)', () => {
    expect(windowSize(5)).toBe(2);
    expect(windowSize(45)).toBe(4);
    expect(windowSize(200)).toBe(8);
  });
  it('weights are clamped to 0.5..12', () => {
    const flat = volatilityWeights([50, 50, 50, 50]);
    expect(flat).toEqual([0.5, 0.5, 0.5]);
    const wild = volatilityWeights([50, 100, 0, 100, 0]);
    expect(Math.max(...wild)).toBe(12);
  });
  it('perfect play scores 100 for both sides', () => {
    const r = gameAccuracy({ winsWhite: [50, 50, 50, 50, 50], movers: ['w', 'b', 'w', 'b'] });
    expect(r.white).toBeCloseTo(100);
    expect(r.black).toBeCloseTo(100);
  });
  it('a single blunder lowers only the blunderer, and harmonic mean punishes it', () => {
    // White blunders on ply 2 (win 50 → 10).
    const wins = [50, 50, 50, 10, 10, 10, 10];
    const movers = ['w', 'b', 'w', 'b', 'w', 'b'] as const;
    const r = gameAccuracy({ winsWhite: wins, movers: [...movers] });
    expect(r.black).toBeCloseTo(100);
    expect(r.white!).toBeLessThan(70);
    expect(r.perMove[2]).toBeCloseTo(moveAccuracy(50, 10));
    // Hand-computed: mean of weighted mean and harmonic mean of [100, a, 100].
    const a = moveAccuracy(50, 10);
    const w = r.weights;
    const wm = (100 * w[0]! + a * w[2]! + 100 * w[4]!) / (w[0]! + w[2]! + w[4]!);
    const hm = 3 / (1 / 100 + 1 / Math.max(1, a) + 1 / 100);
    expect(r.white).toBeCloseTo((wm + hm) / 2, 8);
  });
  it('excluded plies (book/forced) are left out', () => {
    const wins = [50, 20, 20];
    const r = gameAccuracy({ winsWhite: wins, movers: ['w', 'b'], exclude: new Set([0]) });
    expect(r.white).toBeUndefined();
    expect(aggregateAccuracy(r.perMove, r.weights, [])).toBeUndefined();
  });
});

describe('stats', () => {
  it('stdDev and harmonic mean', () => {
    expect(stdDev([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2);
    expect(harmonicMean([1, 4, 4])).toBeCloseTo(2);
    expect(harmonicMean([0, 100])).toBeCloseTo(2 / (1 + 0.01));
  });
});
