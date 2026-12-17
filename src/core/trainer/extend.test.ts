import { describe, expect, it } from 'vitest';
import type { EngineEval } from '@shared/types';
import { fenOf, pvPositions } from '../chess/position';
import { extendPuzzleLine, uniqueBest } from './extend';
import { judgeMove, type Puzzle } from './puzzles';

const ev = (...lines: { cpWhite?: number; mateWhite?: number; pv: string[] }[]): EngineEval => ({
  engine: 'stockfish',
  version: 'test',
  limits: { nodes: 1 },
  multipv: lines.length,
  depth: 20,
  lines: lines.map((l, i) => ({ rank: i + 1, cpWhite: l.cpWhite, mateWhite: l.mateWhite, pvUci: l.pv })),
});

describe('uniqueBest', () => {
  it('needs a clear gap', () => {
    expect(uniqueBest(ev({ cpWhite: 300, pv: ['e2e4'] }, { cpWhite: 20, pv: ['d2d4'] }), 'w')).toBe('e2e4');
    expect(uniqueBest(ev({ cpWhite: 300, pv: ['e2e4'] }, { cpWhite: 250, pv: ['d2d4'] }), 'w')).toBeUndefined();
  });
  it('handles mates from either side', () => {
    expect(uniqueBest(ev({ mateWhite: -2, pv: ['a'] }, { cpWhite: -900, pv: ['b'] }), 'b')).toBe('a');
    expect(uniqueBest(ev({ mateWhite: 2, pv: ['a'] }, { mateWhite: 4, pv: ['b'] }), 'w')).toBe('a');
    expect(uniqueBest(ev({ mateWhite: 2, pv: ['a'] }, { mateWhite: 2, pv: ['b'] }), 'w')).toBeUndefined();
  });
  it('a forced move is not a puzzle step', () => {
    expect(uniqueBest(ev({ cpWhite: 300, pv: ['e2e4'] }), 'w')).toBeUndefined();
  });
});

describe('extendPuzzleLine', () => {
  // Lichess LhTk9 cut to one solver move: after ...Bxc5, Nf6+ forks.
  const fen = '5rk1/p2r1p1p/2n1p1p1/2B5/3bNP2/6P1/P6P/1R3R1K b - - 3 26';
  const at = (moves: string[]) => fenOf(pvPositions(fen, moves)[moves.length]!);

  it('adds the opponent’s best reply and the next unique solver move, then stops', async () => {
    const table = new Map<string, EngineEval>([
      [at(['d4c5', 'e4f6']), ev({ cpWhite: 400, pv: ['g8g7', 'f6d7'] }, { cpWhite: 500, pv: ['g8h8'] })],
      [at(['d4c5', 'e4f6', 'g8g7']), ev({ cpWhite: 400, pv: ['f6d7'] }, { cpWhite: -50, pv: ['f6e4'] })],
      [at(['d4c5', 'e4f6', 'g8g7', 'f6d7']), ev({ cpWhite: 350, pv: ['f8d8'] }, { cpWhite: 380, pv: ['f8b8'] })],
    ]);
    const calls: number[] = [];
    const evaluate = async (fens: string[], multipv: number) => {
      calls.push(multipv);
      // Unknown positions: two equal moves, so the line stops.
      return fens.map((f) => table.get(f) ?? ev({ cpWhite: 350, pv: ['d7c5'] }, { cpWhite: 340, pv: ['d7b6'] }));
    };
    const line = await extendPuzzleLine(fen, ['d4c5', 'e4f6'], evaluate);
    expect(line).toEqual(['d4c5', 'e4f6', 'g8g7', 'f6d7']);
  });

  it('stops at once when the game is over', async () => {
    const mateFen = '6k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1';
    const line = await extendPuzzleLine(mateFen, ['g8h8', 'a1a8'], async () => {
      throw new Error('should not evaluate');
    });
    expect(line).toEqual(['g8h8', 'a1a8']);
  });
});

describe('judgeMove with alternatives', () => {
  it('an accepted alternative ends a longer puzzle', () => {
    const p: Puzzle = {
      id: 'x',
      fen,
      moves: ['d4c5', 'e4f6', 'g8g7', 'f6d7'],
      rating: 1500,
      rd: 350,
      popularity: 0,
      plays: 0,
      themes: [],
      accept: ['f1f2'],
    };
    const solving = fenOf(pvPositions(fen, ['d4c5'])[1]!);
    expect(judgeMove(p, solving, 1, 'e4f6')).toBe('correct');
    expect(judgeMove(p, solving, 1, 'f1f2')).toBe('complete');
  });
});
const fen = '5rk1/p2r1p1p/2n1p1p1/2B5/3bNP2/6P1/P6P/1R3R1K b - - 3 26';
