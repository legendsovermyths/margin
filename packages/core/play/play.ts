import { forSide } from '../maths/winprob';
import type { Color, Ply } from '../types';

/**
 * How a game was played, in a few numbers a comparison across games needs. Kept
 * in its summary, and worked out in just the same way for the games of other
 * players that yours are compared with (bench/peers.ts).
 */
export interface SidePlay {
  moves: number;
  /** Average time per move, and what was left at the end. */
  avgMs?: number;
  leftMs?: number;
  /** Move number on which this side castled. */
  castled?: number;
  checks: number;
  captures: number;
  /** Moves that landed in the opponent's half. */
  forward: number;
  /** Set when this side's chances fell to `DOWN` or lower: did they get back to about level? */
  back?: boolean;
}

export interface PlayFacts {
  /** White's winning chances: the best and worst before the final position, and the final one. */
  high: number;
  low: number;
  final: number;
  w: SidePlay;
  b: SidePlay;
  /** Pieces besides kings and pawns on the board after move 20. */
  piecesAt20?: number;
}

/** Winning chances that count as winning, as losing, and as level again. */
export const WON = 85;
export const LOST = 15;
export const DOWN = 20;
export const LEVEL_AGAIN = 42;

type P = Pick<Ply, 'color' | 'moveNumber' | 'uci' | 'isCheck' | 'isCapture' | 'isCastle' | 'clockMs' | 'timeSpentMs' | 'fenAfter'>;

export function playFacts(plies: readonly P[], winsWhite: readonly number[]): PlayFacts | undefined {
  const n = plies.length;
  if (!n || winsWhite.length <= n || winsWhite.some((w) => w === undefined)) return undefined;
  const before = winsWhite.slice(0, n);
  const side = (c: Color): SidePlay => {
    const mine = plies.filter((p) => p.color === c);
    const times = mine.map((p) => p.timeSpentMs).filter((t): t is number => t !== undefined);
    const left = mine.at(-1)?.clockMs;
    const castled = mine.find((p) => p.isCastle)?.moveNumber;
    const down = winsWhite.findIndex((w, i) => i < n && forSide(w, c) <= DOWN);
    return {
      moves: mine.length,
      ...(times.length ? { avgMs: Math.round(times.reduce((a, b) => a + b, 0) / times.length) } : {}),
      ...(left !== undefined ? { leftMs: left } : {}),
      ...(castled ? { castled } : {}),
      checks: mine.filter((p) => p.isCheck).length,
      captures: mine.filter((p) => p.isCapture).length,
      forward: mine.filter((p) => (c === 'w' ? p.uci[3]! >= '5' : p.uci[3]! <= '4')).length,
      ...(down >= 0 ? { back: winsWhite.slice(down).some((w) => forSide(w, c) >= LEVEL_AGAIN) } : {}),
    };
  };
  const at20 = plies[39]?.fenAfter.split(' ')[0];
  return {
    high: Math.round(Math.max(...before)),
    low: Math.round(Math.min(...before)),
    final: Math.round(winsWhite[n]!),
    w: side('w'),
    b: side('b'),
    ...(at20 ? { piecesAt20: at20.replace(/[^nbrqNBRQ]/g, '').length } : {}),
  };
}

/** The best, worst and final chances of one side. */
export function rangeOf(p: PlayFacts, c: Color): { high: number; low: number; final: number } {
  return c === 'w' ? { high: p.high, low: p.low, final: p.final } : { high: 100 - p.low, low: 100 - p.high, final: 100 - p.final };
}
