import { useEffect, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { backfillPlay } from '@margin/app/journey/backfill';
import { CHESSCOM_STATS, journeyOf, newFocus, refreshStats, type Journey, type Seen } from '@margin/app/journey/journey';
import type { FocusChoice, KeptFocus } from '@margin/core/coach/focus';
import type { ChesscomStats } from '@margin/core/journey/ratings';
import type { GameSummary } from '@margin/core/pipeline/passes';
import type { Kept } from '@margin/core/sync/records';
import type { DayPlan } from '@margin/core/trainer/daily';
import type { Game } from '@margin/core/types';
import { db } from '../../db/schema';
import { keep } from '../../sync/tracking';
import { useApp } from '../../lib/appState';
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
const complete = () =>
  backfillPlay({
    summaries: () => db.gameSummary.toArray(),
    plies: (id) => db.plies.where('gameId').equals(id).sortBy('index'),
    pass: async (id, pass) => (await db.annotations.get([id, pass]))?.data,
    save: (batch) =>
      db.transaction('rw', db.gameSummary, async () => {
        const now = await db.gameSummary.bulkGet(batch.map((s) => s.gameId));
        await db.gameSummary.bulkPut(batch.flatMap((s, i) => (now[i] && !now[i].play ? [{ ...now[i], ...s }] : [])));
      }),
  });

/** You across all your games. Undefined until they are read. */
export function useJourney(): JourneyData | undefined {
  const username = useApp((s) => s.settings?.chesscomUsername);
  const games = useLiveQuery(() => db.games.toArray(), []);
  const summaries = useLiveQuery(() => db.gameSummary.toArray(), []);
  const kept = useLiveQuery(async () => {
    const [seen, focus, chesscom, today] = await db.meta.bulkGet(['journey.seen', 'coach.focus', CHESSCOM_STATS, 'tactics.today']);
    return { seen: seen?.value as Kept<Seen> | undefined, focus: focus?.value as Kept<KeptFocus | null> | undefined, chesscom: chesscom?.value as ChesscomStats | undefined, today: today?.value as Kept<DayPlan> | undefined };
  }, []);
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

export const sawMilestone = (at: number): Promise<void> => keep(db, 'journey.seen', { upTo: at } satisfies Seen, Date.now());

export const workOn = (c: FocusChoice | null): Promise<void> => {
  const now = Date.now();
  return keep(db, 'coach.focus', c && newFocus(c, now), now);
};
