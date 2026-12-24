import { useCallback, useMemo } from 'react';
import { momentRecords, type MomentResult } from '@margin/app/review/moment';
import { startOf, type Start } from '@margin/app/review/start';
import { ownPuzzleAt } from '@margin/core/trainer/ownPuzzles';
import { readLevel } from '@margin/core/level/rating';
import { getStore } from '../../data/store';
import { useStoreQuery } from '../../data/hooks';
import { useSettings } from '../../data/settings';
import type { ReviewData } from './useReviewData';

/** The opening of a finished review, and how its moments are saved (as on the desktop). */
export function useStart(data: ReviewData | null | undefined): { start?: Start; saveMoment(ply: number, r: MomentResult): Promise<boolean> } {
  const summaries = useStoreQuery((s) => s.summaries(), [], ['annotations', 'games']);
  const level = useSettings((s) => readLevel(s.values.level));
  const start = useMemo(() => (data?.complete && summaries ? startOf(data, summaries, level) : undefined), [data, summaries, level]);
  const saveMoment = useCallback(
    async (ply: number, r: MomentResult) => {
      if (!data) return false;
      const store = await getStore();
      const at = ownPuzzleAt(ply, data.game, data.plies, await store.annotations(data.game.id));
      if (!at) return false;
      const { attempt, review, done } = momentRecords(at, r, await store.getPuzzleReview(at.puzzle.id));
      await store.addAttempt(attempt);
      if (review) await store.putPuzzleReview(review);
      else if (done) await store.deletePuzzleReview(at.puzzle.id);
      return !!review && !r.solved;
    },
    [data],
  );
  return { start, saveMoment };
}
