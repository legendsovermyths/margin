import type { SqlStore } from '@margin/app/db/sqlStore';
import { Daily } from '@margin/app/trainer/daily';
import { reviewNewGames } from '@margin/app/trainer/newGames';
import { Practice } from '@margin/app/trainer/practice';
import { PuzzleSource } from '@margin/app/trainer/source';
import { DEFAULT_RATING, type Rating } from '@margin/core/trainer/glicko2';
import type { Kept, KeptKey } from '@margin/core/sync/records';
import { useAnalysis } from '../../analysis/manager';
import { getPuzzleBank } from '../../data/puzzles';
import { useSettings } from '../../data/settings';
import { getStore } from '../../data/store';
import { syncAvailable, syncNow } from '../../sync';
import { importChessCom } from '../library/importer';
import { readConfig } from './config';
import { withExtendedLine } from './extendLine';

/** Same meta key as the desktop; sync replays it from every device's attempts. */
export const RATING_KEY = 'tactics.rating';

export async function loadRating(store?: SqlStore): Promise<Rating> {
  return (await (store ?? (await getStore())).getMeta<Rating>(RATING_KEY)) ?? DEFAULT_RATING;
}

export async function saveRating(r: Rating): Promise<void> {
  await (await getStore()).putMeta(RATING_KEY, r);
}

export async function dueReviews(store: SqlStore, now = Date.now()): Promise<number> {
  return (await store.allPuzzleReviews()).filter((r) => r.dueAt <= now).length;
}

const source = new PuzzleSource({
  attempts: async () => (await getStore()).allAttempts(),
  reviews: async () => (await getStore()).allPuzzleReviews(),
  games: async () => (await getStore()).allGames(),
  summaries: async () => (await getStore()).summaries(),
  review: async (gameId) => {
    const store = await getStore();
    const [plies, annotations] = await Promise.all([store.plies(gameId), store.annotations(gameId)]);
    return { plies, annotations };
  },
  rating: () => loadRating(),
  nextPuzzle: async (q) => (await getPuzzleBank()).next(q),
  extend: (p) => withExtendedLine(p),
  load: async <T,>(key: KeptKey) => (await getStore()).getMeta<Kept<T>>(key),
  save: async (key, value, at) => (await getStore()).keep(key, value, at),
  sync: async () => {
    if (syncAvailable) await syncNow();
  },
});
export const daily = new Daily(source);
export const practice = new Practice(source);

/** Bring in what you played since last time, quietly. */
export function checkNewGames(): void {
  const { values, loaded } = useSettings.getState();
  if (!loaded || !readConfig(values['tactics.config']).newGames) return;
  void reviewNewGames({
    username: values.chesscomUsername as string | undefined,
    importLatest: (u) => importChessCom(u, 1),
    games: async () => (await getStore()).allGames(),
    enqueue: (ids) => useAnalysis.getState().enqueue(ids),
  });
}
