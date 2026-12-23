import { describe, expect, it } from 'vitest';
import { INITIAL_FEN, positionFromFen } from '../chess/position';
import { CHANNELS, TOKENS, encodeBoard, legalMoveIndices, moveProbabilities } from './encode';

const tokens = (fen: string) => {
  const out = new Float32Array(TOKENS);
  encodeBoard(positionFromFen(fen), out);
  return out;
};
const index = (fen: string, uci: string) => legalMoveIndices(positionFromFen(fen)).find((m) => m.uci === uci)?.index;

describe('the human model’s view of the board', () => {
  it('is the same for both sides, seen from the mover', () => {
    // 1. e4 for White, and the mirror image for Black.
    const black = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1';
    expect(tokens(black)).toEqual(tokens(INITIAL_FEN));
    expect(index(black, 'e7e5')).toBe(index(INITIAL_FEN, 'e2e4'));
    expect(tokens(INITIAL_FEN)[4 * CHANNELS + 5]).toBe(1);
    expect(tokens(INITIAL_FEN)[60 * CHANNELS + 11]).toBe(1);
  });
  it('numbers promotions after the ordinary moves, for either side', () => {
    expect(index('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'a7a8n')).toBe(4096 + 3);
    expect(index('k7/8/8/8/8/8/6p1/K6R b - - 0 1', 'g2h1q')).toBe(4096 + (6 * 8 + 7) * 4);
  });
  it('offers castling once, in standard notation', () => {
    const castles = legalMoveIndices(positionFromFen('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1')).map((m) => m.uci);
    expect(castles.filter((u) => u === 'e1g1' || u === 'e1h1')).toEqual(['e1g1']);
    expect(castles.filter((u) => u === 'e1c1' || u === 'e1a1')).toEqual(['e1c1']);
  });
  it('shares certainty among legal moves only', () => {
    const p = moveProbabilities('8/8/8/8/8/k7/8/K7 w - - 0 1', new Float32Array(4352).fill(50));
    expect(p).toEqual({ a1b1: 1 });
  });
});
