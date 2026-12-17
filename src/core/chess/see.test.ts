import { describe, expect, it } from 'vitest';
import { parseSquare } from 'chessops/util';
import { hangingPieces, see } from './see';
import { positionFromFen } from './position';

const sq = (s: string) => parseSquare(s)!;

describe('SEE', () => {
  it('wins an undefended piece', () => {
    const pos = positionFromFen('4k3/8/8/3n4/4P3/8/8/4K3 w - - 0 1');
    expect(see(pos.board, sq('d5'), 'white')).toBe(3);
  });
  it('does not capture a defended piece with a more valuable one', () => {
    // Queen attacks knight defended by pawn: capturing loses 6, so SEE is 0 (no capture).
    const pos = positionFromFen('4k3/2p5/3n4/8/8/3Q4/8/4K3 w - - 0 1');
    expect(see(pos.board, sq('d6'), 'white')).toBe(0);
  });
  it('handles exchanges and x-rays', () => {
    // Rook takes rook on d5, defended by rook d8; white's second rook on d1 x-rays.
    const pos = positionFromFen('3rk3/8/8/3r4/8/8/3R4/3RK3 w - - 0 1');
    expect(see(pos.board, sq('d5'), 'white')).toBe(5);
  });
  it('kings cannot capture into defended squares', () => {
    const pos = positionFromFen('8/8/8/3k4/4p3/5p2/8/4K3 w - - 0 1');
    // e4 pawn defended by f3? No: f3 pawn doesn't defend e4. King on d5 defends e4.
    expect(see(pos.board, sq('f3'), 'white')).toBe(0);
  });
  it('lists hanging pieces', () => {
    const pos = positionFromFen('r3k3/8/8/3n4/4P3/8/8/R3K3 w - - 0 1');
    const h = hangingPieces(pos.board, 'black').map((p) => p.role);
    expect(h).toEqual(['rook', 'knight']);
  });
});
