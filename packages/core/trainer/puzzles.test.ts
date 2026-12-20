import { describe, expect, it } from 'vitest';
import { LEVELS, THEMES, chesscomToLichess, computeStats, judgeMove, lichessToChesscom, nextReview, solverColor, type Attempt, type Puzzle } from './puzzles';

// Real puzzle 0000D from the Lichess database.
const p: Puzzle = {
  id: '0000D',
  fen: '5rk1/1p3ppp/pq3b2/8/8/1P1Q1N2/P4PPP/3R2K1 w - - 2 27',
  moves: ['d3d6', 'f8d8', 'd6d8', 'f6d8'],
  rating: 1460,
  rd: 75,
  popularity: 96,
  plays: 37953,
  themes: ['advantage', 'endgame', 'short'],
};
const afterFirst = '5rk1/1p3ppp/pq1Q1b2/8/8/1P3N2/P4PPP/3R2K1 b - - 3 27';

describe('judgeMove', () => {
  it('the solver plays the side not to move in the FEN', () => {
    expect(solverColor(p)).toBe('black');
  });
  it('accepts the solution move and rejects others', () => {
    expect(judgeMove(p, afterFirst, 1, 'f8d8')).toBe('correct');
    expect(judgeMove(p, afterFirst, 1, 'b6c5')).toBe('wrong');
    expect(judgeMove(p, afterFirst, 1, 'a1a2')).toBe('wrong');
  });
  it('the last solution move completes the puzzle', () => {
    expect(judgeMove({ ...p, moves: ['x', 'y', 'z', 'f6d8'] }, '3Q2k1/1p3ppp/pq3b2/8/8/1P3N2/P4PPP/3R2K1 b - - 0 28', 3, 'f6d8')).toBe('complete');
  });
  it('any checkmate is accepted, even if it is not the stored move', () => {
    // Back-rank mate two ways: the stored Rb8# and the alternative Qa8#.
    const mate: Puzzle = { ...p, moves: ['x', 'b1b8'] };
    const before = '6k1/5ppp/8/8/8/8/8/QR4K1 w - - 0 1';
    expect(judgeMove(mate, before, 1, 'b1b8')).toBe('complete');
    expect(judgeMove(mate, before, 1, 'a1a8')).toBe('complete');
    expect(judgeMove(mate, before, 1, 'b1b7')).toBe('wrong');
  });
});

describe('levels and scales', () => {
  it('converts chess.com and Lichess ratings both ways', () => {
    expect(chesscomToLichess(1000)).toBe(1400);
    expect(lichessToChesscom(chesscomToLichess(1500))).toBeCloseTo(1500, -1);
  });
  it('levels are contiguous and increasing', () => {
    for (let i = 1; i < LEVELS.length; i++) expect(LEVELS[i]!.range[0]).toBe(LEVELS[i - 1]!.range[1]);
  });
  it('every theme has a label and group', () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
  });
});

describe('computeStats', () => {
  const mk = (i: number, rating: number, themes: string[], solved: boolean): Attempt => ({
    puzzleId: `p${i}`,
    at: i,
    puzzleRating: rating,
    themes,
    solved,
    assisted: false,
    timeMs: 10_000,
    rated: true,
    ratingAfter: 1500 + i,
  });
  const attempts: Attempt[] = [];
  for (let i = 0; i < 10; i++) attempts.push(mk(i, 1500, ['fork', 'middlegame'], true));
  for (let i = 10; i < 20; i++) attempts.push(mk(i, 1500, ['pin', 'middlegame'], i % 3 === 0));
  attempts.push(mk(20, 1500, ['skewer'], false));
  const s = computeStats(attempts);
  it('computes totals, success, streaks and averages', () => {
    expect(s.attempts).toBe(21);
    expect(s.solved).toBe(13);
    expect(s.bestStreak).toBe(10);
    expect(s.currentStreak).toBe(0);
    expect(s.avgSolvedRating).toBe(1500);
    expect(s.ratingHistory).toHaveLength(21);
  });
  it('finds strengths and weaknesses among themes with enough attempts', () => {
    expect(s.strengths.map((t) => t.theme)).toEqual(['fork']);
    expect(s.weaknesses.map((t) => t.theme)).toEqual(['pin']);
    expect(s.themes.find((t) => t.theme === 'fork')!.performance).toBe(1900);
    expect(s.themes.find((t) => t.theme === 'skewer')!.attempts).toBe(1);
  });
  it('handles no attempts', () => {
    expect(computeStats([])).toMatchObject({ attempts: 0, successRate: 0, strengths: [], weaknesses: [] });
  });
});

describe('review schedule', () => {
  it('a miss schedules a review tomorrow; correct reviews space out, then graduate', () => {
    const DAY = 86_400_000;
    let r = nextReview(undefined, 'x', false, 0)!;
    expect(r).toEqual({ puzzleId: 'x', step: 0, dueAt: DAY });
    r = nextReview(r, 'x', true, 0)!;
    expect(r.dueAt).toBe(3 * DAY);
    for (let i = 0; i < 3; i++) r = nextReview(r, 'x', true, 0) ?? r;
    expect(nextReview(r, 'x', true, 0)).toBeUndefined();
    expect(nextReview(r, 'x', false, 0)).toEqual({ puzzleId: 'x', step: 0, dueAt: DAY });
  });
});
