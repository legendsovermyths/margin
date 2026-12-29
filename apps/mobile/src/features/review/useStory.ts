import { useEffect, useMemo } from 'react';
import { askForTelling, toldOf, type Told } from '@margin/app/review/story';
import { useStoreQuery } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { getStore } from '../../data/store';
import { summarise, useSync } from '../../sync';
import type { ReviewData } from './useReviewData';

/** How the game went. Signed in, the model's telling replaces Margin's once it arrives. */
export function useStory(data: ReviewData, takeaway?: string): Told | undefined {
  const { id } = data.game;
  const row = useStoreQuery(async (s) => (await s.getRecap(id)) ?? null, [id], ['recap']);
  const told = useMemo(() => (data.complete && row !== undefined ? toldOf(data, row ?? undefined, takeaway) : undefined), [data, row, takeaway]);
  const signedIn = useSync((s) => !!s.user);
  const on = useSettings((s) => s.values.summaries !== false) && signedIn;
  useEffect(() => {
    if (on && told?.unasked) void askForTelling(id, told, summarise).then(async (r) => r && (await getStore()).putRecap(r));
  }, [on, told, id]);
  return told;
}
