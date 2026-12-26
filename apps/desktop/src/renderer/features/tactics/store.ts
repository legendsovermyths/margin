import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_RATING, type Rating } from '@margin/core/trainer/glicko2';
import { INTERACTIVE_NODES, type EngineEval } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import type { Kept, KeptKey } from '@margin/core/sync/records';
import { extendPuzzleLine } from '@margin/core/trainer/extend';
import type { Puzzle, RushKind } from '@margin/core/trainer/puzzles';
import { evalPosition } from '@margin/core/engine/requests';
import { Daily } from '@margin/app/trainer/daily';
import { reviewNewGames } from '@margin/app/trainer/newGames';
import { Practice, type PracticeMode } from '@margin/app/trainer/practice';
import { PuzzleSource } from '@margin/app/trainer/source';
import { useAnalysis } from '../../analysis/manager';
import { db } from '../../db/schema';
import { evaluatePositions } from '../../engine/nativeProvider';
import { useApp } from '../../lib/appState';
import { keep } from '../../sync/tracking';
import { importChessCom } from '../library/importer';

export interface TrainerConfig {
  /** What Practice is set to. */
  mode: PracticeMode;
  /** 'match' follows your rating; otherwise a level id or 'custom'. */
  level: string;
  custom: [number, number];
  themes: string[];
  rated: boolean;
  /** Move on automatically after a clean solve. */
  autoNext: boolean;
  rushKind: RushKind;
  /** Drill one pattern in a rush; empty for a mix. */
  rushTheme: string;
  setSize: number;
  /** Days a week you mean to train. */
  weeklyGoal: number;
  /** Fetch and review your newest games when Tactics opens. */
  newGames: boolean;
  set(patch: Partial<Omit<TrainerConfig, 'set'>>): void;
}

export const useTrainerConfig = create<TrainerConfig>()(
  persist(
    (set) => ({
      mode: 'bank',
      level: 'match',
      custom: [1200, 1800],
      themes: [],
      rated: true,
      autoNext: false,
      rushKind: '3',
      rushTheme: '',
      setSize: 20,
      weeklyGoal: 4,
      newGames: true,
      set: (patch) => set(patch),
    }),
    { name: 'margin.tactics.config' },
  ),
);

const RATING_KEY = 'tactics.rating';

export async function loadRating(): Promise<Rating> {
  const row = await db.meta.get(RATING_KEY);
  return (row?.value as Rating | undefined) ?? DEFAULT_RATING;
}

export async function saveRating(r: Rating): Promise<void> {
  await db.meta.put({ key: RATING_KEY, value: r });
}

const review = async (gameId: string) => {
  const [plies, annotations] = await Promise.all([db.plies.where('gameId').equals(gameId).sortBy('index'), db.annotations.where('gameId').equals(gameId).toArray()]);
  return { plies, annotations };
};

/** Evaluate positions for the trainer: a quick budget, sharing the review's cache. */
export async function evaluate(fens: string[], multipv: number, signal?: AbortSignal): Promise<EngineEval[]> {
  const { version } = await window.margin.engine.status();
  return evaluatePositions(
    fens.map(evalPosition),
    { limits: { nodes: INTERACTIVE_NODES }, multipv, version: version ?? 'unknown', quick: true },
    undefined,
    signal,
  );
}

/**
 * Lengthen a puzzle from your games while each next solver move stays the one
 * clear answer (see extendPuzzleLine). Cached per puzzle and engine.
 */
async function withExtendedLine(p: Puzzle): Promise<Puzzle> {
  if (!p.source) return p;
  const { version } = await window.margin.engine.status();
  const engine = `${version ?? 'unknown'}@${INTERACTIVE_NODES}`;
  const cached = await db.ownPuzzleLines.get(p.id);
  if (cached && cached.engine === engine) return { ...p, moves: cached.moves };
  try {
    const moves = await extendPuzzleLine(p.fen, p.moves, evaluate);
    await db.ownPuzzleLines.put({ id: p.id, moves, engine });
    return { ...p, moves };
  } catch {
    return p;
  }
}

const source = new PuzzleSource({
  attempts: () => db.puzzleAttempts.orderBy('at').toArray(),
  reviews: () => db.puzzleReview.toArray(),
  games: () => db.games.toArray(),
  summaries: () => db.gameSummary.toArray() as Promise<GameSummary[]>,
  review,
  rating: loadRating,
  nextPuzzle: (q) => window.margin.tactics.next(q),
  extend: withExtendedLine,
  load: async <T,>(key: KeptKey) => (await db.meta.get(key))?.value as Kept<T> | undefined,
  save: (key, value, at) => keep(db, key, value, at),
  sync: async () => {
    // Loaded when needed: it reads the preferences kept here.
    const { syncAvailable, syncNow } = await import('../../sync');
    if (syncAvailable) await syncNow();
  },
});
export const daily = new Daily(source);
export const practice = new Practice(source);

/** Bring in what you played since last time, quietly. */
export function checkNewGames(): void {
  if (!useTrainerConfig.getState().newGames) return;
  void reviewNewGames({
    username: useApp.getState().settings?.chesscomUsername,
    importLatest: (u) => importChessCom(u, 1),
    games: () => db.games.toArray(),
    enqueue: (ids) => useAnalysis.getState().enqueue(ids),
  });
}
