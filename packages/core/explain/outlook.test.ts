import { describe, expect, it } from 'vitest';
import { outlook } from './outlook';

// After 4.Ng5 0-0?? style lines aren't needed: a bishop pair given up is easy to see on the board.
const fen = 'rnbqk2r/pppp1ppp/4pn2/8/1bPP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4';
const keeps = [
  ['e2e3', 'e8g8', 'g1e2', 'd7d5', 'a2a3', 'b4e7', 'c4d5', 'f6d5', 'g2g3'],
  ['e2e3', 'b7b6', 'g1e2', 'c8b7', 'a2a3', 'b4e7', 'd4d5', 'e8g8', 'g2g3'],
];

describe('outlook', () => {
  it('needs two searches of both moves', () => {
    expect(outlook(fen, 'white', [keeps[0]!], keeps)).toBeUndefined();
  });

  it('says nothing when both moves lead to the same kind of position', () => {
    expect(outlook(fen, 'white', keeps, keeps)).toBeUndefined();
  });

  it('names a difference that is there after one move and never after the other', () => {
    const start = 'r1bqk2r/pppp1ppp/2n2n2/4p3/1bB1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 1 6';
    // White castles, or walks the king into the middle and loses castling for good.
    const castles = [
      ['e1g1', 'b4c3', 'b2c3', 'd7d6', 'f1e1', 'e8g8', 'h2h3', 'h7h6', 'a2a4'],
      ['e1g1', 'd7d6', 'c3d5', 'e8g8', 'c2c3', 'b4c5', 'h2h3', 'h7h6', 'b2b4'],
    ];
    const walks = [
      ['e1e2', 'c6d4', 'e2e3', 'd7d5', 'c4b3', 'd5d4', 'e3e2', 'c8g4', 'h2h3'],
      ['e1e2', 'd7d5', 'e4d5', 'f6d5', 'c3d5', 'd8d5', 'c4b5', 'e8g8', 'b5c6'],
    ];
    const found = outlook(start, 'white', walks, castles);
    expect(found?.gives).toBe(true);
    expect(found?.kind).toBe('king');
  });
});
