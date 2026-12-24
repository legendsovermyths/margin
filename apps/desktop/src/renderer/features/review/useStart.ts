import { useCallback, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { momentRecords, type MomentResult } from '@margin/app/review/moment';
import { startOf, type Start } from '@margin/app/review/start';
import { ownPuzzleAt } from '@margin/core/trainer/ownPuzzles';
import { db } from '../../db/schema';
import { useApp } from '../../lib/appState';
import type { ReviewData } from './useReviewData';

/** The opening of a finished review, and how its moments are saved. */
export function useStart(data: ReviewData): { start?: Start; saveMoment(ply: number, r: MomentResult): Promise<boolean> } {
  const summaries = useLiveQuery(() => db.gameSummary.toArray(), []);
  const level = useApp((s) => s.settings?.level ?? 'auto');
  const { game, plies, winsWhite, classify, explain, accuracy, complete } = data;
  const start = useMemo(
    () => (complete && summaries ? startOf({ game, plies, winsWhite, classify, explain, accuracy }, summaries, level) : undefined),
    [complete, summaries, game, plies, winsWhite, classify, explain, accuracy, level],
  );
  const saveMoment = useCallback(
    async (ply: number, r: MomentResult) => {
      const rows = await db.annotations.where('gameId').equals(game.id).toArray();
      const at = ownPuzzleAt(ply, game, plies, rows);
      if (!at) return false;
      const { attempt, review, done } = momentRecords(at, r, await db.puzzleReview.get(at.puzzle.id));
      await db.puzzleAttempts.add(attempt);
      if (review) await db.puzzleReview.put(review);
      else if (done) await db.puzzleReview.delete(at.puzzle.id);
      return !!review && !r.solved;
    },
    [game, plies],
  );
  return { start, saveMoment };
}
