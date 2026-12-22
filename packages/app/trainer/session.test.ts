import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RATING } from '@margin/core/trainer/glicko2';
import type { Puzzle, ReviewItem } from '@margin/core/trainer/puzzles';
import type { Refutation } from '@margin/core/trainer/refute';
import type { PuzzleAttemptRow } from '../db/rows';
import { PuzzleSession, type SessionDeps } from './session';

// Real puzzle 0000D from the Lichess database: Black finds Rd8 and Bxd8.
const p: Puzzle = { id: '0000D', fen: '5rk1/1p3ppp/pq3b2/8/8/1P1Q1N2/P4PPP/3R2K1 w - - 2 27', moves: ['d3d6', 'f8d8', 'd6d8', 'f6d8'], rating: 1460, rd: 75, popularity: 96, plays: 37953, themes: ['advantage', 'pin', 'short'] };

let attempts: PuzzleAttemptRow[];
let reviews: Map<string, ReviewItem>;
function session(refute?: SessionDeps['refute']) {
  const s = new PuzzleSession({
    addAttempt: async (a) => void attempts.push(a),
    getReview: async (id) => reviews.get(id),
    putReview: async (r) => void reviews.set(r.puzzleId, r),
    deleteReview: async (id) => void reviews.delete(id),
    saveRating: async () => {},
    feedback: () => {},
    refute,
  });
  s.setRating(DEFAULT_RATING);
  return s;
}
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  attempts = [];
  reviews = new Map();
});
afterEach(() => vi.useRealTimers());

describe('PuzzleSession', () => {
  it('plays the line and records one clean, rated solve', async () => {
    const s = session();
    s.start(p, { source: 'bank', rated: true });
    s.move('f8d8'); // Too early: the opponent has not moved yet.
    await tick(600);
    s.move('f8d8');
    await tick(420);
    s.move('f6d8');
    await tick(0);
    expect(s.getState()).toMatchObject({ status: 'solved', playedSan: ['Rd8', 'Bxd8'] });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ solved: true, rated: true, source: 'bank' });
    expect(s.getState().ratingDelta).toBeGreaterThan(0);
  });

  it('answers a wrong move on the board, takes it back, and keeps the reason', async () => {
    const s = session(async () => ({ reply: 'd6b6', text: 'Kh8 loses a queen after Qxb6.' }));
    s.start(p, { source: 'bank', rated: true });
    await tick(600);
    const solving = s.getState().fen;
    s.move('g8h8');
    expect(s.getState()).toMatchObject({ status: 'wrong', wrongShown: true });
    await tick(500);
    expect(s.getState().lastMove).toEqual(['d6', 'b6']);
    await tick(1200);
    expect(s.getState()).toMatchObject({ status: 'wrong', wrongShown: false, fen: solving, refutation: 'Kh8 loses a queen after Qxb6.' });
    s.move('f8d8');
    expect(s.getState().refutation).toBeUndefined();
    await tick(420);
    s.move('f6d8');
    await tick(0);
    expect(s.getState().status).toBe('failed');
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ solved: false, assisted: false, wrong: 'g8h8' });
    expect(reviews.get('0000D')).toBeDefined();
  });

  it('never waits long for the engine, and still shows a late reason', async () => {
    let answer!: (r: Refutation) => void;
    const s = session(() => new Promise((r) => (answer = r)));
    s.start(p, { source: 'bank', rated: false });
    await tick(600);
    const solving = s.getState().fen;
    s.move('g8h8');
    await tick(1300);
    expect(s.getState()).toMatchObject({ wrongShown: false, fen: solving });
    answer({ reply: 'd6b6', text: 'late' });
    await tick(3000);
    expect(s.getState()).toMatchObject({ fen: solving, refutation: 'late' });
  });

  it('drops an answer that belongs to the previous puzzle', async () => {
    let answer!: (r: Refutation) => void;
    const s = session(() => new Promise((r) => (answer = r)));
    s.start(p, { source: 'bank', rated: false });
    await tick(600);
    s.move('g8h8');
    s.start(p, { source: 'bank', rated: false });
    answer({ reply: 'd6b6', text: 'old' });
    await tick(3000);
    expect(s.getState().status).toBe('solving');
    expect(s.getState().refutation).toBeUndefined();
  });

  it('leaves nothing of the last puzzle behind', async () => {
    const s = session(async () => ({ reply: 'd6b6', text: 'x' }));
    s.start(p, { source: 'bank', rated: true });
    await tick(600);
    s.hint();
    s.move('g8h8');
    await tick(3000);
    s.start(p, { source: 'bank', rated: false });
    expect(s.getState()).toMatchObject({ failed: false, playedSan: [] });
    for (const k of ['refutation', 'hint', 'ratingDelta', 'lastMove', 'elapsedMs'] as const) expect(s.getState()[k], k).toBeUndefined();
    s.start(null, { source: 'bank', rated: false });
    expect(s.getState()).toMatchObject({ status: 'empty' });
    expect(s.getState().puzzle).toBeUndefined();
  });

  it('helps a step at a time: theme, piece, square', async () => {
    const s = session();
    s.start(p, { source: 'bank', rated: false });
    await tick(600);
    s.hint();
    expect(s.getState().hint).toEqual({ theme: 'pin' });
    s.hint();
    s.hint();
    expect(s.getState().hint).toEqual({ theme: 'pin', from: 'f8', to: 'd8' });
    await tick(0);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ solved: false, assisted: true });
  });

  it('shows the solution from wherever the puzzle stands', async () => {
    const s = session(async () => ({ reply: 'd6b6', text: 'x' }));
    s.start(p, { source: 'bank', rated: false });
    await tick(600);
    s.move('g8h8');
    s.reveal();
    await tick(3000);
    expect(s.getState()).toMatchObject({ status: 'revealed', playedSan: ['Rd8', 'Qxd8+', 'Bxd8'] });
    s.retry();
    await tick(600);
    expect(s.getState().status).toBe('solving');
    expect(attempts).toHaveLength(1);
  });
});
