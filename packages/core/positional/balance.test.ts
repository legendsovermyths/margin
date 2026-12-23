import { describe, expect, it } from 'vitest';
import type { EngineEval } from '../types';
import { positionFromFen } from '../chess/position';
import { balanceOf } from './balance';
import { positional } from './sf11';

const ev = (cpWhite: number, pvUci: string[], mateWhite?: number): EngineEval => ({
  engine: 'stockfish', version: '19', limits: {}, multipv: 1, depth: 20,
  lines: [{ rank: 1, ...(mateWhite === undefined ? { cpWhite } : { mateWhite }), pvUci }],
});

describe('the ported terms', () => {
  it('match what Stockfish 11 prints for a position (the whole comparison is bench/positional.ts)', () => {
    const p = positional(positionFromFen('r2q1rk1/ppp2ppp/1b6/3Pp3/3n4/2PPBB1P/PP3PP1/R2Q1RK1 b - - 0 12'))!;
    const show = (s: readonly [number, number]) => s.map((v) => (v / 213).toFixed(2)).join('/');
    expect({ pawns: show(p.terms.pawns.white), king: show(p.terms.king.black), mobility: show(p.terms.mobility.white), threats: show(p.terms.threats.white), space: show(p.terms.space.black) }).toMatchInlineSnapshot(`
      {
        "king": "0.46/-0.05",
        "mobility": "0.60/1.39",
        "pawns": "0.69/-0.06",
        "space": "0.34/0.00",
        "threats": "1.29/0.83",
      }
    `);
  });
  it('have nothing to say in check or against a lone king', () => {
    expect(positional(positionFromFen('4k3/8/8/8/8/8/4q3/4K3 w - - 0 1'))).toBeUndefined();
  });
});

describe('why is this side better?', () => {
  it('counts material in words, and names what a move wins', () => {
    const b = balanceOf('2r5/2p2kpp/p7/2R5/3pP3/3P1bP1/P4P2/2R3K1 w - - 2 29', ev(804, ['c5f5', 'f7e7', 'f5f3', 'g7g6', 'e4e5']))!;
    expect(b.headline).toBe('White is winning');
    expect(b.lines[0]!.text).toBe('White has a rook for a bishop.');
    expect(b.lines[1]!.text).toMatch(/^It's White's move, and Rf5\+ .* wins material by force\.$/);
  });

  it("doesn't call taking back a win", () => {
    const b = balanceOf('r1bq1rk1/p1p1bppp/2pp1B2/4p3/4P3/2NP1N2/PPP2PPP/R2QK2R b KQ - 0 8', ev(-77, ['e7f6', 'e1g1', 'c8g4', 'h2h3']))!;
    expect(b.lines[0]!.text).toBe("It's Black's move, and Bxf6 makes the material even again.");
  });

  it('speaks to the player, about them and their opponent', () => {
    const fen = '1r4k1/ppp2ppp/2n5/3p4/P7/B1PbrP1P/2P2q2/1RKQ3R w - - 0 18';
    const e = ev(-712, ['d1d2', 'e3e1', 'c1b2', 'f2d2']);
    expect(balanceOf(fen, e, 'black')!.headline).toBe('You are winning');
    expect(balanceOf(fen, e, 'white')!.headline).toBe('Your opponent is winning');
    const king = balanceOf(fen, e, 'white')!.lines.find((l) => l.text.includes('king'))!;
    expect(king.text).toMatch(/^Your king is in more danger/);
    expect(king.arrows.length).toBeGreaterThan(0);
  });

  it('only says what is true of the board in front of the reader', () => {
    // Rg8 will attack the queen. Until it's played, nothing does.
    const b = balanceOf('2r2r1k/4q2p/2p5/p3p2P/5pQ1/3P4/PPP2P2/4RRK1 b - - 1 23', ev(-970, ['f8g8', 'f2f3', 'g8g4', 'f3g4', 'e7h4', 'f1f4', 'h4e1']))!;
    expect(b.lines.map((l) => l.text).join(' ')).not.toMatch(/under attack/);
  });

  it("says so when what can be seen doesn't explain it", () => {
    const b = balanceOf('4rrk1/p2q1pb1/b1p3pp/1p2P3/4P3/1BN2NP1/PPP1QP1P/1K1R4 b - - 1 19', ev(-73, ['d7g4', 'f3h4', 'g4e2', 'c3e2', 'f8d8']))!;
    expect(b.lines).toHaveLength(1);
    expect(b.lines[0]!.text).toMatch(/^(No single thing stands out|.*next few moves)/);
  });

  it('gives each side its due when it is even, and says nothing on the first move', () => {
    expect(balanceOf('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ev(28, ['e2e4', 'e7e5']))!.lines[0]!.text).toBe('Nothing stands out for either side.');
    const b = balanceOf('6k1/pB3ppp/1p6/8/5n2/2PP3P/PP3PP1/4rK2 w - - 0 24', ev(39, ['f1e1', 'f4d3', 'e1d2', 'd3f2', 'd2e3', 'f2h1']))!;
    expect(b.side).toBeUndefined();
    expect(b.lines.length).toBeGreaterThan(0);
  });
});
