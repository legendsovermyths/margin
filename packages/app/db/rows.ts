import type { Game, TablebaseResult } from '@margin/core/types';
import type { Attempt, Puzzle, ReviewItem } from '@margin/core/trainer/puzzles';
import type { StudyReview } from '@margin/core/trainer/studyPractice';
import type { SyncTable } from '@margin/core/sync/records';

// Stored record shapes, shared by the desktop (IndexedDB) and the phone (SQLite).

/** One pass output for one game (all per-ply data is stored as arrays inside `data`). */
export interface AnnotationRow {
  gameId: string;
  passId: string;
  passVersion: number;
  stamp: string;
  data: unknown;
  createdAt: number;
}

export interface ArchiveRow {
  url: string;
  username: string;
  etag?: string;
  fetchedAt: number;
  gameCount: number;
}

export interface TablebaseRow {
  /** engine/requests.ts evalKey: the position and its 50-move counter. */
  fenKey: string;
  result: TablebaseResult | null;
  fetchedAt: number;
}

export interface MetaRow {
  key: string;
  value: unknown;
}

export interface StudyChapter {
  id: string;
  name: string;
  pgn: string;
  orientation: 'white' | 'black';
}

export interface StudyRow {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  chapters: StudyChapter[];
}

/** The coach's validated story and key-moment comments for a game. */
export interface CoachRow {
  gameId: string;
  /** Hash of the fact sheet + persona + model; a change regenerates. */
  stamp: string;
  persona: string;
  model: string;
  story: { ref: string; text: string }[];
  storySource: 'coach' | 'template';
  moments: Record<number, { text: string; principle?: string }>;
  /** The coach's validated rewording of each move's bubble sentence, by ply. */
  bubbles?: Record<number, string>;
  createdAt: number;
}

/** A puzzle from your games, extended by the engine into a longer line (cached). */
export interface OwnPuzzleLineRow {
  id: string;
  moves: string[];
  /** Engine version and node budget used, so a different engine re-extends. */
  engine: string;
}

export interface PuzzleAttemptRow extends Attempt {
  id?: number;
  /** Stable id across devices (cloud sync); set when the attempt is saved. */
  uid?: string;
  /** The puzzle itself, so misses can be replayed without the bank. */
  puzzle: Puzzle;
  source: 'bank' | 'games' | 'review';
}

/** A missed puzzle's review schedule, with when it last changed (for sync). */
export type PuzzleReviewRow = ReviewItem & { updatedAt?: number };

/** When a missed study position comes back, with when that last changed (for sync). */
export type StudyReviewRow = StudyReview & { updatedAt?: number };

/** A local change waiting to be uploaded: the record is read again when it is sent. */
export interface OutboxRow {
  /** `${table}:${id}` */
  key: string;
  table: SyncTable;
  id: string;
  /** When it changed (ms); sent as client_updated_at. */
  at: number;
}

/** A game's record minus the per-device analysis bookkeeping. */
export type SyncedGame = Omit<Game, 'analysedAt' | 'analysedWith'>;

/**
 * How the evaluation and tablebase caches are keyed, recorded in `meta`. When
 * it isn't this, nothing in them can be found any more, so they are emptied
 * once. 2: with the 50-move counter and the positions already seen twice.
 */
export const CACHE_KEYS = { key: 'cache.keys', value: 2 } as const;
