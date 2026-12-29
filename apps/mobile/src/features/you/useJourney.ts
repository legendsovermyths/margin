import { useEffect, useMemo } from 'react';
import { backfillPlay } from '@margin/app/journey/backfill';
import { CHESSCOM_STATS, journeyOf, newFocus, refreshStats, type Journey, type Seen } from '@margin/app/journey/journey';
import type { FocusChoice, KeptFocus } from '@margin/core/coach/focus';
import type { ChesscomStats } from '@margin/core/journey/ratings';
import type { GameSummary } from '@margin/core/pipeline/passes';
import type { Kept } from '@margin/core/sync/records';
import type { DayPlan } from '@margin/core/trainer/daily';
import type { Game } from '@margin/core/types';
import { useStoreQuery } from '../../data/hooks';
import { getStore } from '../../data/store';
import { useSettings } from '../../data/settings';
import { fetchChesscomStats } from '../library/importer';

export interface JourneyData {
  games: Game[];
  summaries: GameSummary[];
  chesscom?: ChesscomStats;
  /** Today's puzzles, once there is a list. */
  today?: Kept<DayPlan>;
  journey: Journey;
  now: number;
}

/** Bring reviews from older versions up to date with what the journey reads. */
async function complete(): Promise<void> {
  const store = await getStore();
  await backfillPlay({
    summaries: () => store.summaries(),
    plies: (id) => store.plies(id),
    pass: async (id, pass) => (await store.annotationStore.load(id, pass))?.data,
    save: (batch) => store.completeSummaries(batch),
  });
}

/** You across all your games. Undefined until they are read. */
export function useJourney(): JourneyData | undefined {
  const username = useSettings((st) => st.values.chesscomUsername as string | undefined);
  const games = useStoreQuery((s) => s.allGames(), [], ['games']);
  const summaries = useStoreQuery((s) => s.summaries(), [], ['game_summary']);
  const kept = useStoreQuery(
    async (s) => ({ seen: await s.getMeta<Kept<Seen>>('journey.seen'), focus: await s.getMeta<Kept<KeptFocus | null>>('coach.focus'), chesscom: await s.getMeta<ChesscomStats>(CHESSCOM_STATS), today: await s.getMeta<Kept<DayPlan>>('tactics.today') }),
    [],
    ['meta:journey.seen', 'meta:coach.focus', `meta:${CHESSCOM_STATS}`, 'meta:tactics.today'],
  );
  const missing = summaries?.filter((s) => !s.play).length;
  useEffect(() => {
    if (missing) void complete().catch((e: Error) => console.warn('[journey]', e.message));
  }, [missing]);
  // Without chess.com's own record, no rating can be called your highest.
  useEffect(() => {
    if (kept && username) refreshStats(kept.chesscom, () => fetchChesscomStats(username));
  }, [kept, username]);
  return useMemo(() => {
    if (!games || !summaries || !kept) return undefined;
    const now = Date.now();
    return { games, summaries, chesscom: kept.chesscom, today: kept.today, now, journey: journeyOf({ games, summaries, ...kept, now }) };
  }, [games, summaries, kept]);
}

export const sawMilestone = async (at: number): Promise<void> => (await getStore()).keep('journey.seen', { upTo: at } satisfies Seen, Date.now());

export const workOn = async (c: FocusChoice | null): Promise<void> => {
  const now = Date.now();
  await (await getStore()).keep('coach.focus', c && newFocus(c, now), now);
};
