import { describe, expect, it } from 'vitest';
import type { EngineEval, EngineLine } from '../types';
import { refute } from './refute';

const ev = (l: Partial<EngineLine>, terminal?: EngineEval['terminal']): EngineEval => ({ engine: 'sf', version: '19', limits: {}, multipv: 1, depth: 20, lines: [{ rank: 1, pvUci: [], ...l }], terminal });

describe('refute', () => {
  it('names a back-rank mate', () => {
    expect(refute('6k1/5ppp/8/8/8/8/1r3PPP/R5K1 w - - 0 1', 'a1a7', ev({ mateWhite: -1, pvUci: ['b2b1'] }))).toEqual({ reply: 'b2b1', text: 'Ra7 allows Rb1#, checkmate.' });
  });
  it('names the piece lost and the tactic that wins it', () => {
    // The knight steps to a square where the pawn takes it.
    const r = refute('4k3/8/3p4/8/2N5/8/8/4K3 w - - 0 1', 'c4e5', ev({ cpWhite: -150, pvUci: ['d6e5', 'e1e2'] }))!;
    expect(r.reply).toBe('d6e5');
    expect(r.text).toMatch(/^Ne5 loses a knight: dxe5 wins the knight on e5\.$/);
  });
  it('speaks from the solver’s side when Black is solving', () => {
    expect(refute('4k3/8/8/8/8/3K4/4P3/7r b - - 0 1', 'h1h8', ev({ cpWhite: -30, pvUci: ['e2e4'] }))!.text).toBe('Rh8 only keeps +0.3 for you after e4.');
    expect(refute('r3k3/8/8/8/8/8/4P3/4K3 b - - 0 1', 'a8a7', ev({ cpWhite: -500, pvUci: ['e2e4'] }))!.text).toBe('Ra7 is good for you, but there is something much stronger.');
  });
  it('covers slower mates and stalemate', () => {
    expect(refute('7k/8/6K1/8/8/8/8/R7 w - - 0 1', 'a1a2', ev({ mateWhite: 1, pvUci: ['h8g8', 'a2a8'] }))!.text).toBe('Ra2 still mates, but more slowly.');
    expect(refute('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1', 'f1f7', ev({}, 'stalemate'))!.text).toBe('Qf7 is stalemate, so the game is drawn.');
  });
});
