import { describe, expect, it } from 'vitest';
import { materialSwing } from './material';

describe('materialSwing', () => {
  it('counts a piece left to be taken', () => {
    expect(materialSwing('4k3/8/8/4p3/3N4/8/8/4K3 w - - 0 1', 'e1e2', ['d4f3', 'e5e4'], ['e5d4', 'e2d3'])).toEqual({ played: -3, best: 0, gap: 3 });
  });
  it('counts a trade as nothing', () => {
    const fen = '4k3/3p4/2n5/8/8/8/6B1/4K3 w - - 0 1';
    expect(materialSwing(fen, 'g2c6', ['g2c6', 'd7c6'], ['d7c6', 'e1e2'])).toEqual({ played: 0, best: 0, gap: 0 });
  });
  it('sees material lost either way', () => {
    // Pawn e4 forks bishop d3 and knight f3: Bxe4 Nxe4 or Bc4 exf3 both give up a piece.
    const fen = '4k3/8/5n2/8/4p3/3B1N2/8/4K3 w - - 0 1';
    const m = materialSwing(fen, 'd3c4', ['d3e4', 'f6e4', 'e1e2'], ['e4f3', 'e1f2', 'e8e7']);
    expect(m.best).toBe(-2);
    expect(m.played).toBe(-3);
    expect(m.gap).toBe(1);
  });
});
