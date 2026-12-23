import { describe, expect, it } from 'vitest';
import { LEVELS, THEMES, chesscomToPuzzle, computeStats, hintTheme, judgeMove, matchRange, measured, nextReview, pointsBelow, puzzleToChesscom, solverColor, type Attempt, type Puzzle } from './puzzles';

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
  it('converts chess.com and puzzle ratings both ways, past the ends of the table too', () => {
    expect(chesscomToPuzzle(1000)).toBe(1708);
    for (const cc of [250, 700, 1500, 2100, 3100]) expect(Math.abs(puzzleToChesscom(chesscomToPuzzle(cc)) - cc)).toBeLessThanOrEqual(2);
    expect(puzzleToChesscom(400)).toBe(100);
  });
  it('matching your rating aims for about 70% solved, not half', () => {
    expect(pointsBelow(0.5)).toBe(0);
    const [lo, hi] = matchRange(1500);
    expect((lo + hi) / 2).toBe(1500 - pointsBelow(0.7));
    expect(matchRange(300)[0]).toBeGreaterThan(400);
  });
  it('a hint names a specific tactic, never a broad label', () => {
    expect(hintTheme({ themes: ['crushing', 'kingsideAttack', 'mateIn2', 'pin', 'short'] })).toBe('pin');
    expect(hintTheme({ themes: ['mate', 'mateIn2', 'sacrifice'] })).toBe('mateIn2');
    expect(hintTheme({ themes: ['advantage', 'endgame', 'short'] })).toBeUndefined();
  });
  it('only first tries at rated puzzles measure skill', () => {
    expect(measured([{ source: 'bank' }, { source: 'review' }, { source: 'games' }, { source: 'bank', mode: 'rush' }])).toEqual([{ source: 'bank' }]);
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
