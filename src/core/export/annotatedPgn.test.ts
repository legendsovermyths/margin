import { describe, expect, it } from 'vitest';
import type { EngineEval } from '@shared/types';
import { buildGame, parsePgnGames } from '../chess/pgn';
import { annotatedPgn } from './annotatedPgn';

const pgn = '[Event "Test"]\n[White "A"]\n[Black "B"]\n[Result "*"]\n[TimeControl "60"]\n\n1. e4 {[%clk 0:00:59]} e5 {[%clk 0:00:58]} 2. Qh5 {[%clk 0:00:57]} Nc6 {[%clk 0:00:55]} 3. Bc4 {[%clk 0:00:55]} Nf6 {[%clk 0:00:50]} 4. Qxf7# *';
const ev = (cp: number | undefined, pv: string[], mate?: number): EngineEval => ({
  engine: 'stockfish',
  version: 't',
  limits: {},
  multipv: 1,
  depth: 10,
  lines: [{ rank: 1, cpWhite: cp, mateWhite: mate, pvUci: pv }],
});

describe('annotatedPgn', () => {
  it('round-trips moves and carries evals, clocks, NAGs, text and variations', () => {
    const [parsed] = parsePgnGames(pgn);
    const { game, plies } = buildGame(parsed!, { source: 'pgn', pgn });
    const evals = [
      ev(30, ['e2e4']),
      ev(30, ['e7e5']),
      ev(30, ['g1f3']),
      ev(20, ['b8c6']),
      ev(20, ['f1c4']),
      ev(500, ['d8e7']),
      ev(undefined, ['h5f7'], 1),
      { ...ev(100000, []), terminal: 'checkmate' as const },
    ];
    const out = annotatedPgn({
      game,
      plies,
      evals,
      classes: ['book', 'book', 'inaccuracy', 'best', 'best', 'blunder', 'best'],
      texts: ['', '', 'Inaccuracy. Qh5 is premature.', '', '', 'Blunder. Nf6 allows mate in 1.', ''],
      annotator: 'Margin (Stockfish test)',
    });
    expect(out).toContain('[Annotator "Margin (Stockfish test)"]');
    expect(out).toContain('[%eval 0.20]');
    expect(out).toContain('[%eval #1]');
    expect(out).toContain('[%clk 0:00:50]');
    expect(out).toContain('$4');
    expect(out).toContain('$6');
    expect(out).toContain('Blunder. Nf6 allows mate in 1.');
    expect(out).toMatch(/\( 3\.\.\. Qe7/);
    const [back] = parsePgnGames(out);
    expect(back!.error).toBeUndefined();
    expect(back!.moves.map((m) => m.san)).toEqual(plies.map((p) => p.san));
    expect(back!.moves[5]!.clockMs).toBe(50_000);
  });
});
