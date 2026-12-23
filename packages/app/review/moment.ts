import { nextReview, type Because, type Puzzle, type ReviewItem } from '@margin/core/trainer/puzzles';
import type { PuzzleAttemptRow } from '../db/rows';

/** How a guided moment went: found alone, or shown (after a wrong try or straight away). */
export interface MomentResult {
  solved: boolean;
  timeMs: number;
  because?: Because;
}

/**
 * A moment of a review, saved as an unrated attempt at that position, and its
 * place in the missed-puzzle schedule: what wasn't found comes back tomorrow.
 * One that was found needs no schedule, unless it was already on it, and one
 * with several good answers can't come back as a puzzle.
 */
export function momentRecords({ puzzle, clear }: { puzzle: Puzzle; clear: boolean }, r: MomentResult, existing: ReviewItem | undefined, now = Date.now()): { attempt: Omit<PuzzleAttemptRow, 'id' | 'uid'>; review?: ReviewItem; done: boolean } {
  const review = clear ? nextReview(existing, puzzle.id, r.solved, now) : undefined;
  return {
    attempt: {
      puzzleId: puzzle.id,
      at: now,
      puzzleRating: puzzle.rating,
      themes: puzzle.themes,
      solved: r.solved,
      assisted: !r.solved,
      timeMs: r.timeMs,
      rated: false,
      puzzle,
      source: 'games',
      ...(r.because ? { because: r.because } : {}),
    },
    ...(review ? { review } : {}),
    done: clear && !review && !!existing,
  };
}
