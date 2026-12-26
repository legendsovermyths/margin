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
  it('a pinned piece cannot take', () => {
    // The g3 pawn is pinned to its king by the queen on g5.
    const pos = positionFromFen('1k3r1r/pppB1pp1/7p/4p1q1/P1P1Pn2/6P1/2P1QP2/3RR1K1 w - - 1 22');
    expect(see(pos.board, sq('f4'), 'white')).toBe(0);
  });
  it('a pinned piece takes along the pin', () => {
    expect(see(positionFromFen('4r1k1/8/8/8/8/8/4R3/4K3 w - - 0 1').board, sq('e8'), 'white')).toBe(5);
  });
  it('a check is not a pin', () => {
    // White is in check from the rook, but a1 still guards the knight.
    expect(see(positionFromFen('4kb2/8/8/4r3/8/N7/8/R3K3 w - - 0 1').board, sq('a3'), 'black')).toBe(0);
  });
  it('a pinned defender does not take back, but still keeps a king away', () => {
    // The knight on e7 guards d5 and is pinned to e8.
    expect(see(positionFromFen('4k3/4n3/8/3p4/8/8/4R3/3RK3 w - - 0 1').board, sq('d5'), 'white')).toBe(1);
    expect(see(positionFromFen('4k3/4n3/8/3p4/4K3/8/4R3/8 w - - 0 1').board, sq('d5'), 'white')).toBe(0);
  });
  it('lists hanging pieces', () => {
    const pos = positionFromFen('r3k3/8/8/3n4/4P3/8/8/R3K3 w - - 0 1');
    const h = hangingPieces(pos.board, 'black').map((p) => p.role);
    expect(h).toEqual(['rook', 'knight']);
  });
});
