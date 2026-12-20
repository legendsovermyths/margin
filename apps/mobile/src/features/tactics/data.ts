import type { SqlStore } from '@margin/app/db/sqlStore';
import { DEFAULT_RATING, type Rating } from '@margin/core/trainer/glicko2';
import { getStore } from '../../data/store';

/** Same meta key as the desktop; sync replays it from every device's attempts. */
export const RATING_KEY = 'tactics.rating';

export async function loadRating(store?: SqlStore): Promise<Rating> {
  return (await (store ?? (await getStore())).getMeta<Rating>(RATING_KEY)) ?? DEFAULT_RATING;
}

export async function saveRating(r: Rating): Promise<void> {
  await (await getStore()).putMeta(RATING_KEY, r);
}

/** Ids of the most recent attempts, newest first. */
export async function recentPuzzleIds(limit = 3000): Promise<string[]> {
  const rows = await (await getStore()).allAttempts();
  return rows
    .slice(-limit)
    .reverse()
    .map((r) => r.puzzleId);
}

export async function dueReviews(store: SqlStore, now = Date.now()): Promise<number> {
  return (await store.allPuzzleReviews()).filter((r) => r.dueAt <= now).length;
}
