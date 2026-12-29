import { describe, expect, it } from 'vitest';
import { positionFromFen } from '../chess/position';
import { combinations } from './combinations';
import { matePattern } from './matePatterns';
import { setUp, tagMove } from './motifs';

// Positions from the Lichess puzzle database (CC0), with the label they carry there.
const at = (fen: string, moves: string, prev?: string) => combinations(fen, moves.split(' '), prev);

describe('tactics over two moves', () => {
  const labelled: [string, string, string, string, object][] = [
    ['deflection', '8/1R3ppk/6bp/2Q1q3/P3p3/3r3P/1P3PP1/2R3K1 b - - 2 33', 'd3d1 c1d1 e5c5', 'e3c5', { defender: { role: 'rook', square: 'c1' }, target: { role: 'queen', square: 'c5' } }],
    ['attraction', '8/8/1R3p2/4pkp1/2P5/2q5/1p1NKPPP/8 w - - 6 37', 'b6f6 f5f6 d2e4 f6f5 e4c3', 'e6f5', { target: { role: 'king' }, square: 'f6' }],
    ['trapped', '2kr3r/pb1n1p1p/2p1pqpQ/3p4/8/B1PR3P/P1P2PP1/4R1K1 w - - 7 19', 'd3f3 f6f3 g2f3', 'e8c8', { target: { role: 'queen', square: 'f6' } }],
    ['x-ray', '1R1r2k1/5p1p/5qpB/1Q6/p5n1/P7/1P3PP1/6K1 w - - 5 31', 'b5e8 d8e8 b8e8', 'e5g4', { by: { role: 'rook', square: 'b8' }, defender: { role: 'rook', square: 'd8' } }],
    ['interference', '8/2qk1p2/p3p3/1p6/4QrP1/1P3N2/P3K1P1/8 w - - 15 42', 'f3e5 d7e7 e4f4', 'f6f4', { defender: { role: 'queen', square: 'c7' }, target: { role: 'rook', square: 'f4' } }],
    ['clearance', '6k1/5pp1/B4q1p/2p1rP2/1p6/1P6/P1PP2Q1/2K3R1 b - - 0 31', 'e5e1 g1e1 f6a1', 'b7a6', { square: 'e5' }],
    ['removes-defender', 'r2q1rk1/p1pb2pp/2p1n3/2bpp3/3N1P2/2P1B3/PP4PP/RN1Q1R1K w - - 0 15', 'd4e6 d7e6 e3c5', 'f6e5', { defender: { role: 'knight', square: 'e6' }, target: { role: 'bishop', square: 'c5' } }],
    ['in-between', 'r2r2k1/5p1p/5Rp1/4p3/2b1P3/1P3P1P/1qP1Q1P1/3R3K w - - 0 24', 'd1d8 a8d8 e2c4 b2c1 h1h2', 'a6c4', { target: { role: 'bishop', square: 'c4' } }],
  ];
  for (const [kind, fen, moves, prev, what] of labelled) {
    it(`finds ${kind}`, () => {
      expect(at(fen, moves, prev).find((c) => c.kind === kind)).toMatchObject(what);
      // Without the follow-up that wins, there is no tactic to name.
      expect(at(fen, moves.split(' ')[0]!, prev)).toEqual([]);
    });
  }
  it('a simple recapture is not a lure, and stepping out of check is not a deflection', () => {
    expect(at('r5k1/5Qpp/8/8/8/8/6PP/5RK1 b - - 0 1', 'g8h8 f7f8 a8f8 f1f8')).toEqual([]);
    const c = at('r6k/5Qpp/8/8/8/8/6PP/5RK1 w - - 0 1', 'f7f8 a8f8 f1f8');
    expect(c.map((x) => x.kind)).not.toContain('attraction');
  });
  it('names a checkmate only when it is that one', () => {
    expect(matePattern(positionFromFen('6rk/5Npp/8/8/8/8/8/6K1 b - - 0 1'))).toBe('smothered');
    expect(matePattern(positionFromFen('3R2k1/5ppp/8/8/8/8/8/6K1 b - - 0 1'))).toBe('back-rank');
    expect(matePattern(positionFromFen('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1'))).toBeUndefined();
  });
  it('says so when the best move only sets the tactic up', () => {
    const fen = '4k3/8/8/8/8/2N5/8/r3K2R w K - 0 1';
    expect(tagMove(fen, 'e1d2', ['a1h1']).length).toBe(0);
    expect(setUp(fen, ['e1d2', 'a1h1'])).toBeUndefined();
  });
});
