import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INITIAL_FEN, positionFromFen } from '../chess/position';
import { parsePgnGames } from '../chess/pgn';
import { MIXEDNESS_THRESHOLD, backrankSparse, dividePhases, isEndgame, isMiddlegame, majorsAndMinors, mixedness, phaseOf } from './divider';

describe('divider', () => {
  it('the initial position is the opening', () => {
    const b = positionFromFen(INITIAL_FEN).board;
    expect(majorsAndMinors(b)).toBe(14);
    expect(backrankSparse(b)).toBe(false);
    expect(mixedness(b)).toBeLessThan(MIXEDNESS_THRESHOLD);
    expect(isMiddlegame(b)).toBe(false);
  });
  it('detects a sparse back rank', () => {
    // White has moved queen and both knights off the back rank and castled.
    const b = positionFromFen('r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/2NPBN2/PPPQ1PPP/R4RK1 b kq - 0 7').board;
    expect(backrankSparse(b)).toBe(true);
    expect(isMiddlegame(b)).toBe(true);
  });
  it('detects endgames by piece count', () => {
    expect(isEndgame(positionFromFen('8/5pk1/6p1/8/3R4/6P1/5PK1/3r4 w - - 0 40').board)).toBe(true);
    expect(isEndgame(positionFromFen(INITIAL_FEN).board)).toBe(false);
  });
  it('divides a real game in order', () => {
    const pgn = readFileSync(resolve(__dirname, '../fixtures/chesscom-game.json'), 'utf8');
    const [g] = parsePgnGames(JSON.parse(pgn).pgn as string);
    const fens = [g!.initialFen, ...g!.moves.map((m) => m.fenAfter)];
    const d = dividePhases(fens);
    expect(d.middlegameStart).toBeGreaterThan(6);
    if (d.endgameStart !== undefined) expect(d.endgameStart).toBeGreaterThanOrEqual(d.middlegameStart!);
    expect(phaseOf(0, d)).toBe('opening');
    expect(phaseOf(d.middlegameStart!, d)).toBe('middlegame');
  });
  it('a game that starts in an endgame has no opening or middlegame span', () => {
    const d = dividePhases(['8/8/4k3/8/8/4K3/4P3/8 w - - 0 1']);
    expect(d).toEqual({ middlegameStart: 0, endgameStart: 0 });
    expect(phaseOf(0, d)).toBe('endgame');
  });
});
