import { describe, expect, it } from 'vitest';
import type { EngineEval } from '@shared/types';
import { whyFacts, whyItWorks } from './whyItWorks';

const ev = (...lines: { cpWhite?: number; mateWhite?: number; pv: string[] }[]): EngineEval => ({
  limits: { nodes: 1 },
  depth: 20,
  nodes: 1,
  multipv: lines.length,
  engine: 'stockfish',
  version: 'test',
  lines: lines.map((l, i) => ({ rank: i + 1, cpWhite: l.cpWhite, mateWhite: l.mateWhite, pvUci: l.pv })),
});

describe('why it works', () => {
  // Lichess LhTk9: after ...Bxc5, Nf6+ forks king and rook on d7.
  const fork = {
    fen: '5rk1/p2r1p1p/2n1p1p1/2B5/3bNP2/6P1/P6P/1R3R1K b - - 3 26',
    moves: ['d4c5', 'e4f6', 'g8g7', 'f6d7'],
  };

  it('names the fork and the material it wins once captures stop', () => {
    const f = whyFacts({ ...fork, final: ev({ cpWhite: 180, pv: ['f8d8', 'd7c5'] }) })!;
    expect(f.solverSan).toEqual(['Nf6+', 'Nxd7']);
    expect(f.motifs[0]).toMatchObject({ san: 'Nf6+', motif: { kind: 'fork' } });
    // Bishop for rook: White ends the exchange up.
    expect(f.materialGain).toBe(2);
    const text = whyItWorks(f);
    expect(text[0]).toMatch(/^Nf6\+ forks the king/);
    expect(text).toContain('Once the captures are over you have won a rook for a bishop, 2 points of material.');
  });

  it('cancels like pieces traded off', () => {
    // Qxd5 Qxd5 Nxd5+: queens come off and White is a pawn up.
    const f = whyFacts({
      fen: '3qk3/8/8/3p4/8/2N5/8/3QK3 b - - 0 1',
      moves: ['e8e7', 'd1d5', 'd8d5', 'c3d5'],
      final: ev({ cpWhite: 150, pv: ['e7e6', 'd5c3'] }),
    })!;
    expect(f.trade).toEqual({ won: ['pawn'], lost: [] });
    expect(whyItWorks(f)).toContain('Once the captures are over you have won a pawn, 1 point of material.');
  });

  it('does not claim material when the last move can still be answered', () => {
    const f = whyFacts({ ...fork, final: ev({ cpWhite: 180, pv: [] }) })!;
    // Nxd7 is a capture with no engine reply known: material is not settled.
    expect(f.materialGain).toBeUndefined();
  });

  it('compares with the runner-up from the solver’s side', () => {
    const f = whyFacts({
      ...fork,
      first: ev({ cpWhite: 260, pv: ['e4f6', 'g8g7'] }, { cpWhite: -150, pv: ['f1f3', 'c5d4'] }),
    })!;
    expect(whyItWorks(f)).toContain('The next best move, Rf3, only keeps −1.5 for you, against +2.6 after Nf6+.');
  });

  it('reports checkmate, with evaluations flipped for Black', () => {
    // Lichess pLpQ5: ...Qd4 then ...Qxb4#.
    const f = whyFacts({
      fen: '5Q2/5p1R/1kpp1P2/4p3/4P3/KPNP4/2n2q2/3R4 w - - 3 36',
      moves: ['a3a4', 'f2d4', 'b3b4', 'd4b4'],
      first: ev({ mateWhite: -2, pv: ['f2d4'] }, { cpWhite: 300, pv: ['f2f1'] }),
    })!;
    expect(f.mates).toBe(true);
    const text = whyItWorks(f);
    expect(text).toEqual([
      'Qd4+ starts a forced mate in 2.',
      'Qxb4# delivers checkmate.',
      'The next best move, Qf1, only keeps −3.0 for you, against #2 after Qd4+.',
    ]);
  });
});
