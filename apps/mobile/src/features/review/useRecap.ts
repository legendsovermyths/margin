import { useEffect, useMemo } from 'react';
import { askForRecap, recapOf, type Recap } from '@margin/app/review/recap';
import { useStoreQuery } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import { getStore } from '../../data/store';
import { summarise, useSync } from '../../sync';
import type { ReviewData } from './useReviewData';

/** A few lines on how the game went. Signed in, the model's telling replaces Margin's once it arrives. */
export function useRecap(data: ReviewData): Recap | undefined {
  const { id } = data.game;
  const row = useStoreQuery(async (s) => (await s.getRecap(id)) ?? null, [id], ['recap']);
  const recap = useMemo(() => (data.complete && row !== undefined ? recapOf(data, row ?? undefined) : undefined), [data, row]);
  const signedIn = useSync((s) => !!s.user);
  const on = useSettings((s) => s.values.summaries !== false) && signedIn;
  useEffect(() => {
    if (on && recap?.unasked) void askForRecap(id, recap, summarise).then(async (r) => r && (await getStore()).putRecap(r));
  }, [on, recap, id]);
  return recap;
}
