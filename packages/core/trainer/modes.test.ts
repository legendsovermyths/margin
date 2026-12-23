import { describe, expect, it } from 'vitest';
import type { EngineEval, Game } from '../types';
import { buildGame, parsePgnGames } from '../chess/pgn';
import { allowedFromGame, isSound, quietFromGame, quietNote } from './ownPuzzles';
import type { Attempt, Puzzle } from './puzzles';
import { rushBest, rushRating } from './rush';
import { currentSet } from './sets';

type Row = Attempt & { puzzle: Puzzle };
const row = (at: number, puzzleId: string, o: Partial<Attempt>): Row => ({ puzzleId, at, puzzleRating: 1500, themes: [], solved: true, assisted: false, timeMs: 1000, rated: false, puzzle: { id: puzzleId } as Puzzle, ...o });

describe('rush', () => {
  it('gets harder with every solve, within the set', () => {
    expect(rushRating(1500, 0)).toBe(1000);
    expect(rushRating(1500, 13)).toBeGreaterThan(1500);
    expect(rushRating(700, 0)).toBeGreaterThanOrEqual(600);
  });
  it('keeps a best per kind and theme', () => {
    const run = (id: string, n: number, o: object = {}) => Array.from({ length: n + 1 }, (_, i) => row(i, `${id}${i}`, { solved: i < n, rush: { id, kind: '3', ...o } }));
    const all = [...run('a', 5), ...run('b', 9), ...run('c', 12, { theme: 'fork' }), ...run('d', 20, { kind: '5' })];
    expect(rushBest(all, '3')).toBe(9);
    expect(rushBest(all, '3', undefined, 'b')).toBe(5);
    expect(rushBest(all, '3', 'fork')).toBe(12);
    expect(rushBest(all, 'open')).toBeUndefined();
  });
});

describe('repeated sets', () => {
  const set = (round: number, id = 's') => ({ set: { id, size: 3, round } });
  it('collects the first round, then repeats it in order', () => {
    expect(currentSet([row(1, 'x', {})])).toBeUndefined();
    const first = [row(1, 'a', set(1)), row(2, 'b', { ...set(1), solved: false })];
    expect(currentSet(first)!.next).toEqual({ tag: { id: 's', size: 3, round: 1 }, puzzle: undefined });
    const second = [...first, row(3, 'c', set(1)), row(4, 'a', set(2))];
    const s = currentSet(second)!;
    expect(s.next).toMatchObject({ tag: { round: 2 }, puzzle: { id: 'b' } });
    expect(s.rounds).toEqual([{ round: 1, done: 3, solved: 2, ms: 3000 }, { round: 2, done: 1, solved: 1, ms: 1000 }]);
  });
  it('rolls over to the next round, and the latest set is the current one', () => {
    const done = [row(1, 'a', set(1)), row(2, 'b', set(1)), row(3, 'c', set(1))];
    expect(currentSet(done)!.next).toMatchObject({ tag: { round: 2 }, puzzle: { id: 'a' } });
    expect(currentSet([...done, row(9, 'z', set(1, 't'))])!.id).toBe('t');
  });
});

describe('positions from your games', () => {
  const [parsed] = parsePgnGames('[White "me"]\n[Black "them"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d3 d6 *');
  const built = buildGame(parsed!, { source: 'pgn', pgn: '', myUsername: 'me' });
  const game: Game = { ...built.game, analysedAt: 1, myColor: 'w' };
  const ev = (...lines: [string, number][]): EngineEval => ({ engine: '', version: '', limits: {}, multipv: 3, depth: 1, lines: lines.map(([m, cpWhite], i) => ({ rank: i + 1, cpWhite, pvUci: [m] })) });
  // Before White's fifth move: several quiet moves are equally good.
  const level = ev(['d2d3', 30], ['e1g1', 25], ['b2b4', 20]);
  const rows = (evals: EngineEval[], extra: object = {}) => [
    { passId: 'engine', data: { evals } },
    { passId: 'opening', data: { inBook: built.plies.map((_, i) => i < 8) } },
    ...Object.entries(extra).map(([passId, data]) => ({ passId, data })),
  ];
  const all = (at8: EngineEval) => built.plies.map((_, i) => (i === 8 ? at8 : level));

  it('a quiet position has several good moves and nothing to win', () => {
    const [q, ...rest] = quietFromGame(game, built.plies, rows(all(level)));
    expect(rest).toEqual([]);
    expect(q).toMatchObject({ quiet: true, moves: ['g8f6', 'd2d3'], accept: ['e1g1', 'b2b4'] });
    expect(quietNote(q!).join(' ')).toBe('Nothing to win here, so a sound move is the answer. The engine’s first choice was d3. O-O and b4 are about as good.');
  });
  it('leaves out one clear best move, captures, and decided games', () => {
    for (const e of [ev(['d2d3', 150], ['e1g1', 25], ['b2b4', 20]), ev(['f3e5', 30], ['e1g1', 25], ['b2b4', 20]), ev(['d2d3', 900], ['e1g1', 890], ['b2b4', 880])])
      expect(quietFromGame(game, built.plies, rows(all(e)))).toEqual([]);
  });
  it('a sound move gives little away', () => {
    const fen = built.plies[8]!.fenBefore;
    expect(isSound(fen, 'h2h3', level, ev(['d7d6', 5]))).toBe(true);
    expect(isSound(fen, 'f3e5', level, ev(['c6e5', -250]))).toBe(false);
  });
  it('turns a mistake round, so you find what it allowed', () => {
    const evals = all(level);
    evals[9] = ev(['f6e4', -300], ['d7d6', 0], ['a7a6', 0]);
    const extra = { classify: { moves: built.plies.map((_, i) => ({ cls: i === 8 ? 'blunder' : 'best', bestWin: 52 })) }, tactics: { missed: [], threats: built.plies.map((_, i) => (i === 8 ? [{ kind: 'fork', targets: [], lineSan: [] }] : [])) } };
    const [a, ...rest] = allowedFromGame(game, built.plies, rows(evals, extra));
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ moves: ['d2d3', 'f6e4'], themes: ['fork'], source: { allowed: true, played: 'd3' } });
  });
});
