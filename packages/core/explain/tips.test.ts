import { describe, expect, it } from 'vitest';
import type { ExplainFacts } from './facts';
import { takeaway, tipFor } from './tips';

const base: ExplainFacts = {
  ply: 10, moveNumber: 6, side: 'White', moveSan: 'Nf3', cls: 'mistake', evalBefore: '0.0', evalAfter: '−2.0', lossPct: 15,
  bestLineSan: [], replyLineSan: [], motifsPlayed: [], motifsMissed: [], threats: [], phase: 'middlegame',
};
const knight = { role: 'knight', square: 'e5', color: 'w' } as const;

describe('tips', () => {
  it('follows the reason the explanation gives', () => {
    expect(tipFor({ ...base, loose: { piece: knight, cause: 'defender', replySan: 'Bxe5' } })).toBe('what-it-guarded');
    expect(tipFor({ ...base, loose: { piece: knight, cause: 'moved', replySan: 'Bxe5' } })).toBe('can-it-be-taken');
    expect(tipFor({ ...base, ignoredThreat: { piece: knight, direct: true, replySan: 'Bxe5' } })).toBe('what-attacks');
    expect(tipFor({ ...base, missedMateIn: 2, bestSan: 'Qxf7#' })).toBe('checks-first');
    expect(tipFor({ ...base, outlook: { kind: 'king', gives: true } })).toBe('king-safe');
  });

  it('puts the bigger story first: a missed queen over a lost pawn', () => {
    const f = { ...base, lineLoss: { net: 1, lineSan: ['Bxe5'] }, missedWin: { net: 9 }, bestSan: 'Bxd8' };
    expect(tipFor(f)).toBe('free-pieces');
  });

  it('only gives a tip that fits the move it would have found', () => {
    expect(tipFor({ ...base, missedMateIn: 3, bestSan: 'Qh6' })).toBeUndefined();
    expect(tipFor({ ...base, missedWin: { net: 3 }, bestSan: 'Bb5' })).toBeUndefined();
    expect(tipFor({ ...base, missedWin: { net: 3 }, bestSan: 'Bb5+' })).toBe('checks-first');
    expect(tipFor({ ...base, allowsMateIn: 2, replyLineSan: ['Qh3'] })).toBe('if-you-passed');
    expect(tipFor({ ...base, allowsMateIn: 1, replyLineSan: ['Qxf7#'] })).toBe('their-checks');
  });

  it('stays quiet about good moves and about what nothing could have saved', () => {
    expect(tipFor({ ...base, cls: 'good', missedWin: { net: 3 } })).toBeUndefined();
    expect(tipFor({ ...base, lostEitherWay: true, materialLost: 3 })).toBeUndefined();
    expect(tipFor({ ...base, allowsMateIn: 3, matedAnyway: true })).toBeUndefined();
  });

  it('takes one habit from a game: what cost the most, a repeated slip before a single one', () => {
    const slip = (ply: number, lossPct: number): ExplainFacts => ({ ...base, ply, lossPct, ignoredThreat: { piece: knight, direct: true, replySan: 'Bxe5' } });
    const once: ExplainFacts = { ...base, ply: 30, lossPct: 35, missedMateIn: 1, bestSan: 'Qh7#' };
    expect(takeaway([slip(10, 15), slip(20, 15), once], 'White')).toEqual({ tip: 'what-attacks', plies: [10, 20] });
    expect(takeaway([slip(10, 15), slip(20, 15), once], 'Black')).toBeUndefined();
  });
});
