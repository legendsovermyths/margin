import { useEffect, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { askForTelling, toldOf, type Told } from '@margin/app/review/story';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';
import { summarise, useSync } from '../../sync';
import type { ReviewData } from './useReviewData';

/** How the game went. Signed in, the model's telling replaces Margin's once it arrives. */
export function useStory(data: ReviewData, takeaway?: string): Told | undefined {
  const { id } = data.game;
  const row = useLiveQuery(async () => (await db.recaps.get(id)) ?? null, [id]);
  const { complete, game, plies, winsWhite, classify, explain } = data;
  const told = useMemo(
    () => (complete && row !== undefined ? toldOf({ game, plies, winsWhite, classify, explain }, row ?? undefined, takeaway) : undefined),
    [complete, row, game, plies, winsWhite, classify, explain, takeaway],
  );
  const signedIn = useSync((s) => !!s.user);
  const on = useApp((s) => s.settings?.summaries ?? false) && signedIn;
  useEffect(() => {
    if (on && told?.unasked) void askForTelling(id, told, summarise).then((r) => r && db.recaps.put(r));
  }, [on, told, id]);
  return told;
}
