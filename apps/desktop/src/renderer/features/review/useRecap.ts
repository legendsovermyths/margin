import { useEffect, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { askForRecap, recapOf, type Recap } from '@margin/app/review/recap';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';
import { summarise, useSync } from '../../sync';
import type { ReviewData } from './useReviewData';

/** A few lines on how the game went. Signed in, the model's telling replaces Margin's once it arrives. */
export function useRecap(data: ReviewData): Recap | undefined {
  const { id } = data.game;
  const row = useLiveQuery(async () => (await db.recaps.get(id)) ?? null, [id]);
  const { complete, game, plies, winsWhite, classify, explain } = data;
  const recap = useMemo(
    () => (complete && row !== undefined ? recapOf({ game, plies, winsWhite, classify, explain }, row ?? undefined) : undefined),
    [complete, row, game, plies, winsWhite, classify, explain],
  );
  const signedIn = useSync((s) => !!s.user);
  const on = useApp((s) => s.settings?.summaries ?? false) && signedIn;
  useEffect(() => {
    if (on && recap?.unasked) void askForRecap(id, recap, summarise).then((r) => r && db.recaps.put(r));
  }, [on, recap, id]);
  return recap;
}
