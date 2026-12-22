import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_RATING, type Rating } from '@margin/core/trainer/glicko2';
import { ENGINE_PRESETS, type EngineEval } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import { extendPuzzleLine } from '@margin/core/trainer/extend';
import { ownPuzzlesFromGame } from '@margin/core/trainer/ownPuzzles';
import type { Puzzle } from '@margin/core/trainer/puzzles';
import { fenKey } from '@margin/core/chess/position';
import { Daily, recentBankIds } from '@margin/app/trainer/daily';
import { reviewNewGames } from '@margin/app/trainer/newGames';
import { useAnalysis } from '../../analysis/manager';
import { db } from '../../db/schema';
import { evaluatePositions } from '../../engine/nativeProvider';
import { useApp } from '../../lib/appState';
import { importChessCom } from '../library/importer';

export type PuzzleSource = 'bank' | 'games';

export interface TrainerConfig {
  source: PuzzleSource;
  /** 'match' follows your rating; otherwise a level id or 'custom'. */
  level: string;
  custom: [number, number];
  themes: string[];
  rated: boolean;
  /** Move on automatically after a clean solve. */
  autoNext: boolean;
  /** Days a week you mean to train. */
  weeklyGoal: number;
  /** Fetch and review your newest games when Tactics opens. */
  newGames: boolean;
  set(patch: Partial<Omit<TrainerConfig, 'set'>>): void;
}

export const useTrainerConfig = create<TrainerConfig>()(
  persist(
    (set) => ({
      source: 'bank',
      level: 'match',
      custom: [1200, 1800],
      themes: [],
      rated: true,
      autoNext: false,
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

/** Evaluate positions for the trainer: the Fast budget, sharing the review's cache. */
export async function evaluate(fens: string[], multipv: number, signal?: AbortSignal): Promise<EngineEval[]> {
  const { version } = await window.margin.engine.status();
  return evaluatePositions(
    fens.map((fen) => ({ fen, fenKey: fenKey(fen) })),
    { limits: { nodes: ENGINE_PRESETS.fast.nodes }, multipv, version: version ?? 'unknown', quick: true },
    undefined,
    signal,
  );
}

/** Every puzzle from your reviewed games. */
export async function buildOwnPuzzles(): Promise<Puzzle[]> {
  const games = await db.games.filter((g) => !!g.analysedAt && !!g.myColor).toArray();
  const out: Puzzle[] = [];
  for (const g of games) {
    const { plies, annotations } = await review(g.id);
    out.push(...ownPuzzlesFromGame(g, plies, annotations));
  }
  return out;
}

/**
 * Lengthen a puzzle from your games while each next solver move stays the one
 * clear answer (see extendPuzzleLine). Cached per puzzle and engine.
 */
export async function withExtendedLine(p: Puzzle): Promise<Puzzle> {
  if (!p.source) return p;
  const { version } = await window.margin.engine.status();
  const engine = `${version ?? 'unknown'}@${ENGINE_PRESETS.fast.nodes}`;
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

export async function recentPuzzleIds(): Promise<string[]> {
  return recentBankIds(await db.puzzleAttempts.orderBy('at').reverse().limit(3000).toArray());
}

export const daily = new Daily({
  attempts: () => db.puzzleAttempts.orderBy('at').toArray(),
  reviews: () => db.puzzleReview.toArray(),
  games: () => db.games.toArray(),
  summaries: () => db.gameSummary.toArray() as Promise<GameSummary[]>,
  review,
  rating: loadRating,
  nextPuzzle: (q) => window.margin.tactics.next(q),
  extend: withExtendedLine,
});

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
