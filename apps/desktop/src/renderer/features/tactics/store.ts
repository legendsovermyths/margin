import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_RATING, type Rating } from '@margin/core/trainer/glicko2';
import { db } from '../../db/schema';

export type PuzzleSource = 'bank' | 'games';

export interface TrainerConfig {
  source: PuzzleSource;
  /** 'match' follows your rating; otherwise a level id or 'custom'. */
  level: string;
  custom: [number, number];
  themes: string[];
  rated: boolean;
  /** Seconds before moving on automatically after a solve (0 = wait for Next). */
  autoNext: boolean;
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

export async function recentPuzzleIds(limit = 3000): Promise<string[]> {
  const rows = await db.puzzleAttempts.orderBy('at').reverse().limit(limit).toArray();
  return rows.map((r) => r.puzzleId);
}
