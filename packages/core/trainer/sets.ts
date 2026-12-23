import type { Attempt, Puzzle, SetTag } from './puzzles';

/**
 * Repeating a set (the Woodpecker method): solve a fixed set of puzzles, then
 * the same ones again, faster each round. The set is simply the puzzles of its
 * first round, so everything is read from the attempts and nothing else is stored.
 */

export const SET_SIZES = [20, 50, 100];

export interface Round {
  round: number;
  done: number;
  solved: number;
  /** Time spent solving. */
  ms: number;
}

export interface PuzzleSet {
  id: string;
  size: number;
  rounds: Round[];
  /** The puzzle to do next, and where it belongs; no puzzle while the first round still collects new ones. */
  next: { tag: SetTag; puzzle?: Puzzle };
}

/** The set you are working on: the latest one started. */
export function currentSet(attempts: readonly (Attempt & { puzzle: Puzzle })[]): PuzzleSet | undefined {
  const tagged = attempts.filter((a) => a.set).sort((a, b) => a.at - b.at);
  const last = tagged[tagged.length - 1]?.set;
  if (!last) return undefined;
  const mine = tagged.filter((a) => a.set!.id === last.id);
  const byRound = new Map<number, typeof mine>();
  for (const a of mine) {
    const round = byRound.get(a.set!.round) ?? [];
    // The same puzzle on two devices counts once.
    if (!round.some((x) => x.puzzleId === a.puzzleId)) byRound.set(a.set!.round, [...round, a]);
  }
  const rounds = [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([round, xs]): Round => ({ round, done: xs.length, solved: xs.filter((x) => x.solved).length, ms: xs.reduce((s, x) => s + x.timeMs, 0) }));
  const latest = rounds[rounds.length - 1]!;
  const round = latest.done >= last.size ? latest.round + 1 : latest.round;
  const done = new Set((byRound.get(round) ?? []).map((a) => a.puzzleId));
  const puzzle = round === 1 ? undefined : byRound.get(1)?.find((a) => !done.has(a.puzzleId))?.puzzle;
  return { id: last.id, size: last.size, rounds, next: { tag: { id: last.id, size: last.size, round }, puzzle } };
}
