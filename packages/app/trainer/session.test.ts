import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RATING } from '@margin/core/trainer/glicko2';
import type { Place, Puzzle, ReviewItem } from '@margin/core/trainer/puzzles';
import type { Refutation } from '@margin/core/trainer/refute';
import type { PuzzleAttemptRow } from '../db/rows';
import type { Practice } from './practice';
import { RushRun } from './rush';
import { PuzzleSession, type SessionDeps } from './session';

// Real puzzle 0000D from the Lichess database: Black finds Rd8 and Bxd8.
const p: Puzzle = { id: '0000D', fen: '5rk1/1p3ppp/pq3b2/8/8/1P1Q1N2/P4PPP/3R2K1 w - - 2 27', moves: ['d3d6', 'f8d8', 'd6d8', 'f6d8'], rating: 1460, rd: 75, popularity: 96, plays: 37953, themes: ['advantage', 'pin', 'short'] };

let attempts: PuzzleAttemptRow[];
let reviews: Map<string, ReviewItem>;
function session(refute?: SessionDeps['refute'], sound?: SessionDeps['sound']) {
  const s = new PuzzleSession({
    addAttempt: async (a) => void attempts.push(a),
    getReview: async (id) => reviews.get(id),
    putReview: async (r) => void reviews.set(r.puzzleId, r),
    deleteReview: async (id) => void reviews.delete(id),
    saveRating: async () => {},
    feedback: () => {},
    refute,
    sound,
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

  it('can be left after a miss and picked up at the same move, counting once', async () => {
    let place: Place | null | undefined;
    const keep = (x: Place | null) => void (place = x);
    const a = session();
    a.start(p, { source: 'games', rated: true, keep });
    await tick(600);
    a.move('g8h8');
    await tick(700);
    a.move('f8d8');
    await tick(420);
    expect(place).toMatchObject({ puzzleId: p.id, step: 3, failed: true });
    a.dispose();

    const b = session();
    b.start(p, { source: 'games', rated: true, keep, at: place! });
    expect(b.getState()).toMatchObject({ status: 'solving', step: 3, failed: true, playedSan: ['Rd8'], lastMove: ['d6', 'd8'], fen: a.getState().fen });
    b.move('f6d8');
    expect(b.getState().status).toBe('failed');
    await b.settled;
    expect(place).toBeNull();
    expect(attempts).toHaveLength(1);
    // Trying it again afterwards leaves nothing open.
    b.retry();
    await tick(600);
    b.move('f8d8');
    await tick(420);
    expect(place).toBeNull();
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
    expect(s.getState().hint).toEqual({ text: 'Theme: pin' });
    s.hint();
    s.hint();
    expect(s.getState().hint).toEqual({ text: 'Theme: pin', from: 'f8', to: 'd8' });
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

  it('in a quiet position any sound move solves it, the rest are answered', async () => {
    const quiet: Puzzle = { ...p, id: 'q:x:1', moves: ['d3d6', 'b6c5'], accept: ['a6a5'], quiet: true };
    const s = session(async () => ({ reply: 'd6b6', text: 'why' }), async (_fen, uci) => uci === 'b6b5');
    s.start(quiet, { source: 'games', rated: false, mode: 'judge' });
    await tick(600);
    const solving = s.getState().fen;
    expect(s.getState().blind).toBe(true);
    s.move('g8h8');
    expect(s.getState()).toMatchObject({ status: 'checking', wrongShown: true });
    await tick(3000);
    expect(s.getState()).toMatchObject({ status: 'wrong', fen: solving, wrongShown: false, refutation: 'why' });
    s.move('b6b5');
    await tick(10);
    expect(s.getState()).toMatchObject({ status: 'failed', playedSan: ['Qb5'] });
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ wrong: 'g8h8', mode: 'judge' });
  });

  it('an engine failure never costs you a quiet position', async () => {
    const s = session(undefined, async () => Promise.reject(new Error('no engine')));
    s.start({ ...p, moves: ['d3d6', 'b6c5'], quiet: true }, { source: 'games', rated: false });
    await tick(600);
    s.move('g8h8');
    await tick(10);
    expect(s.getState()).toMatchObject({ status: 'solving', failed: false, wrongShown: false });
    expect(attempts).toHaveLength(0);
  });

  it('without being told, the first hint only says whether there is a tactic', async () => {
    const s = session();
    s.start(p, { source: 'bank', rated: false, blind: true });
    await tick(600);
    const hints = [1, 2, 3, 4].map(() => (s.hint(), s.getState().hint));
    expect(hints).toEqual([{ text: 'There is a tactic here.' }, { text: 'Theme: pin' }, { text: 'Theme: pin', from: 'f8' }, { text: 'Theme: pin', from: 'f8', to: 'd8' }]);
  });

  it('a set’s misses stay in the set', async () => {
    const s = session();
    s.start(p, { source: 'bank', rated: false, mode: 'set', set: { id: 's', size: 20, round: 1 } });
    await tick(600);
    s.reveal();
    await tick(0);
    expect(attempts[0]).toMatchObject({ solved: false, set: { round: 1 } });
    expect(reviews.size).toBe(0);
  });
});

describe('RushRun', () => {
  const setup = () => {
    const s = session(async () => ({ reply: 'd6b6', text: 'x' }));
    let n = 0;
    const asked: number[] = [];
    const practice = {
      rushSetup: async () => ({ level: 1500, exclude: [] }),
      rush: async (tag: object, solved: number) => {
        asked.push(solved);
        return { puzzle: { ...p, id: `r${++n}`, moves: ['d3d6', 'f8d8'] }, opts: { source: 'bank', rated: false, mode: 'rush', rush: tag } };
      },
    } as unknown as Practice;
    return { s, run: new RushRun(s, practice), asked };
  };

  it('counts solves, moves straight on, and ends at the third miss', async () => {
    const { s, run, asked } = setup();
    void run.start('open');
    for (const move of ['f8d8', 'g8h8', 'f8d8', 'g8h8', 'g8h8']) {
      await tick(300);
      s.move(move);
      await tick(800);
    }
    expect(run.getState()).toMatchObject({ status: 'over', solved: 2, misses: 3 });
    expect(asked).toEqual([0, 1, 1, 2, 2]);
    expect(attempts.map((a) => a.solved)).toEqual([true, false, true, false, false]);
    expect(new Set(attempts.map((a) => a.rush!.id)).size).toBe(1);
  });

  it('stops when time is up, without counting the puzzle on the board', async () => {
    const { s, run } = setup();
    void run.start('3');
    await tick(300);
    s.move('f8d8');
    await tick(180_000);
    expect(run.getState()).toMatchObject({ status: 'over', solved: 1, misses: 0 });
    expect(attempts).toHaveLength(1);
    expect(s.getState().puzzle).toBeUndefined();
  });
});
