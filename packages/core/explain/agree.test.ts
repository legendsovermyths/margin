import { describe, expect, it } from 'vitest';
import { motifsThatHold, surelyGains } from './agree';
import type { Motif } from '../tactics/motifs';

// White can take the knight on d5; in the second line Black gets the piece back.
const FEN = '4k3/8/8/3n4/8/4b3/8/3RK3 w - - 0 1';
const wins = ['d1d5', 'e8e7', 'd5d3', 'e3f4', 'e1e2', 'f4e5', 'e2e3', 'e5f6'];
const givesBack = ['d1d5', 'e3f2', 'e1f2', 'e8e7', 'd5d1', 'e7e6', 'd1d2', 'e6e7'];
const knight: Motif = { kind: 'hanging', by: { role: 'rook', square: 'd5', color: 'w' }, targets: [{ role: 'knight', square: 'd5', color: 'b' }], lineSan: ['Rxd5'], gain: 3 };

describe('claims that hold in every search', () => {
  it('uses the least any search shows', () => {
    expect(surelyGains(FEN, [wins])).toBe(3);
    expect(surelyGains(FEN, [givesBack])).toBe(6);
    expect(surelyGains(FEN, [wins, givesBack])).toBe(3);
    expect(surelyGains(FEN, [wins, ['e1e2', 'd5c3', 'e2e3', 'c3d1', 'e3d2', 'd1b2', 'd2c2', 'b2c4']])).toBeLessThan(0);
  });
  it('drops a tactic one search doesn’t confirm, and leaves the rest alone', () => {
    const mate: Motif = { kind: 'mate-threat', targets: [], lineSan: ['Rxd5'], mateIn: 2 };
    expect(motifsThatHold([knight, mate], FEN, 'white', [wins, givesBack])).toEqual([knight, mate]);
    expect(motifsThatHold([knight, mate], FEN, 'white', [wins, ['d1c1', 'e3c1']])).toEqual([mate]);
  });
});
