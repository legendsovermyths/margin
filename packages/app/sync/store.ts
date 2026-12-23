import type { Color, Game, Ply } from '@margin/core/types';
import type { ReviewBundle, SyncTable } from '@margin/core/sync/records';
import type { AnnotationRow, CoachRow, OutboxRow, OwnPuzzleLineRow, PuzzleAttemptRow, PuzzleReviewRow, StudyReviewRow, StudyRow } from '../db/rows';

/** Everything a review bundle is built from, for one game. */
export interface ReviewParts {
  annotations: AnnotationRow[];
  summary?: unknown;
  coach?: CoachRow;
}

/**
 * The storage the sync engine needs. The desktop implements it on IndexedDB,
 * the phone on SQLite.
 *
 * Methods named `remote…` apply changes pulled from the cloud: they must not
 * be queued for upload again. Every other local change to synced data is
 * queued in the outbox by the platform's store when it is written.
 */
export interface SyncStore {
  getMeta<T>(key: string): Promise<T | undefined>;
  putMeta(key: string, value: unknown): Promise<void>;

  /** The oldest queued changes, leaving out those of the tables in `except`. */
  outboxBatch(limit: number, except?: ReadonlySet<string>): Promise<OutboxRow[]>;
  outboxGet(key: string): Promise<OutboxRow | undefined>;
  /** Queue changes; with `keepWaiting`, a change already queued keeps its own time. */
  outboxPut(rows: OutboxRow[], opts?: { keepWaiting?: boolean }): Promise<void>;
  /** Remove sent changes, unless they changed again meanwhile. */
  outboxSent(rows: OutboxRow[]): Promise<void>;

  getGame(id: string): Promise<Game | undefined>;
  allGames(): Promise<Game[]>;
  reviewParts(gameId: string): Promise<ReviewParts>;
  coachCreatedAt(gameId: string): Promise<number | undefined>;
  remotePutGame(game: Game, plies: Ply[]): Promise<void>;
  remoteSetMyColor(gameId: string, color: Color): Promise<void>;
  /** Delete a game and everything derived from it. */
  remoteDeleteGame(gameId: string): Promise<void>;
  /** Replace a game's review with one pulled from the cloud. */
  remotePutReview(gameId: string, bundle: ReviewBundle): Promise<void>;

  getStudy(id: string): Promise<StudyRow | undefined>;
  allStudies(): Promise<StudyRow[]>;
  remotePutStudy(study: StudyRow): Promise<void>;
  /** Delete a study and its practice schedule. */
  remoteDeleteStudy(id: string): Promise<void>;

  getStudyReview(id: string): Promise<StudyReviewRow | undefined>;
  allStudyReviews(): Promise<StudyReviewRow[]>;
  remotePutStudyReview(row: StudyReviewRow): Promise<void>;
  remoteDeleteStudyReview(id: string): Promise<void>;

  attemptByUid(uid: string): Promise<PuzzleAttemptRow | undefined>;
  allAttempts(): Promise<PuzzleAttemptRow[]>;
  remoteAddAttempt(attempt: PuzzleAttemptRow): Promise<void>;

  getPuzzleReview(puzzleId: string): Promise<PuzzleReviewRow | undefined>;
  allPuzzleReviews(): Promise<PuzzleReviewRow[]>;
  remotePutPuzzleReview(row: PuzzleReviewRow): Promise<void>;
  remoteDeletePuzzleReview(puzzleId: string): Promise<void>;

  getOwnLine(id: string): Promise<OwnPuzzleLineRow | undefined>;
  allOwnLines(): Promise<OwnPuzzleLineRow[]>;
  remotePutOwnLine(row: OwnPuzzleLineRow): Promise<void>;
}

export function outboxRow(table: SyncTable, id: string, at: number): OutboxRow {
  return { key: `${table}:${id}`, table, id, at };
}
