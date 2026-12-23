import { describe, expect, it } from 'vitest';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import { momentRecords } from './moment';

const p: Puzzle = { id: 'g:1:5', fen: '', moves: ['e2e4', 'e7e5'], rating: 1500, rd: 350, popularity: 0, plays: 0, themes: ['pin'] };
const DAY = 86_400_000;

describe('a guided moment', () => {
  it('comes back tomorrow when it was shown, with what the player said about it', () => {
    const r = momentRecords({ puzzle: p, clear: true }, { solved: false, timeMs: 4000, because: 'unseen' }, undefined, 1000);
    expect(r.attempt).toMatchObject({ puzzleId: 'g:1:5', solved: false, assisted: true, rated: false, source: 'games', because: 'unseen' });
    expect(r.review).toEqual({ puzzleId: 'g:1:5', step: 0, dueAt: 1000 + DAY });
  });
  it('is remembered, but never comes back, when several answers were good', () => {
    const r = momentRecords({ puzzle: p, clear: false }, { solved: false, timeMs: 1, because: 'time' }, undefined);
    expect(r.attempt.because).toBe('time');
    expect(r.review).toBeUndefined();
  });
  it('needs no schedule when it was found, and moves on one that has it', () => {
    expect(momentRecords({ puzzle: p, clear: true }, { solved: true, timeMs: 1 }, undefined).review).toBeUndefined();
    expect(momentRecords({ puzzle: p, clear: true }, { solved: true, timeMs: 1 }, { puzzleId: p.id, step: 0, dueAt: 0 }, 0).review?.step).toBe(1);
  });
});
