import type { Color } from '@shared/types';
import { clamp, harmonicMean, stdDev, weightedMean } from './stats';

/**
 * Accuracy of one move (0..100) from the mover's win% before and after.
 * Exponential decay curve fitted by Lichess (re-implemented).
 */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100;
  const drop = winBefore - winAfter;
  const raw = 103.1668 * Math.exp(-0.04354 * drop) - 3.1669 + 1;
  return clamp(raw, 0, 100);
}

export interface AccuracyInput {
  /** Win% from White's PoV for positions 0..N (N = number of plies). */
  winsWhite: readonly number[];
  /** Mover of each ply (length N). */
  movers: readonly Color[];
  /** Plies to leave out of the averages (book, forced). */
  exclude?: ReadonlySet<number>;
}

export interface AccuracyResult {
  /** Per-ply accuracy for the mover (length N). */
  perMove: number[];
  /** Volatility weight used for each ply (length N). */
  weights: number[];
  white?: number;
  black?: number;
}

/** Sliding-window size used for volatility weights. */
export function windowSize(plyCount: number): number {
  return clamp(Math.floor(plyCount / 10), 2, 8);
}

/**
 * Volatility weight per ply: std-dev of White win% over a window of positions
 * ending at the position after the move, clamped to 0.5..12.
 */
export function volatilityWeights(winsWhite: readonly number[]): number[] {
  const n = winsWhite.length - 1;
  if (n <= 0) return [];
  const ws = Math.min(windowSize(n), winsWhite.length);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const end = i + 2; // exclusive: includes position i+1
    const start = clamp(end - ws, 0, winsWhite.length - ws);
    out.push(clamp(stdDev(winsWhite.slice(start, start + ws)), 0.5, 12));
  }
  return out;
}

/** Combined accuracy for a subset of plies: mean of the volatility-weighted mean and the harmonic mean. */
export function aggregateAccuracy(perMove: readonly number[], weights: readonly number[], plies: readonly number[]): number | undefined {
  if (!plies.length) return undefined;
  const wm = weightedMean(plies.map((i) => [perMove[i]!, weights[i]!] as const));
  const hm = harmonicMean(plies.map((i) => perMove[i]!));
  if (wm === undefined || hm === undefined) return undefined;
  return (wm + hm) / 2;
}

export function gameAccuracy(input: AccuracyInput): AccuracyResult {
  const { winsWhite, movers } = input;
  const perMove = movers.map((c, i) => {
    const before = winsWhite[i]!;
    const after = winsWhite[i + 1]!;
    return c === 'w' ? moveAccuracy(before, after) : moveAccuracy(100 - before, 100 - after);
  });
  const weights = volatilityWeights(winsWhite);
  const plies = (c: Color) => movers.map((m, i) => (m === c && !input.exclude?.has(i) ? i : -1)).filter((i) => i >= 0);
  return {
    perMove,
    weights,
    white: aggregateAccuracy(perMove, weights, plies('w')),
    black: aggregateAccuracy(perMove, weights, plies('b')),
  };
}
