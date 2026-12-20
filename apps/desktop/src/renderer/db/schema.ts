import Dexie, { type Table } from 'dexie';
import type { Game, Ply, PositionRecord, TablebaseResult } from '@margin/core/types';
import type { GameSummary } from '@margin/core/pipeline/passes';
import type { Attempt, Puzzle, ReviewItem } from '@margin/core/trainer/puzzles';
import type { SyncTable } from '@margin/core/sync/records';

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
  fenKey: string;
  result: TablebaseResult | null;
  fetchedAt: number;
}

/** LLM rephrasings that passed validation, keyed by ply. */
export interface ExplanationRow {
  gameId: string;
  plyIndex: number;
  text: string;
  model: string;
  template: string;
  createdAt: number;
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

/** A local change waiting to be uploaded: the record is read again when it is sent. */
export interface OutboxRow {
  /** `${table}:${id}` */
  key: string;
  table: SyncTable;
  id: string;
  /** When it changed (ms); sent as client_updated_at. */
  at: number;
}

export class MarginDB extends Dexie {
  games!: Table<Game, string>;
  plies!: Table<Ply, [string, number]>;
  positions!: Table<PositionRecord, string>;
  annotations!: Table<AnnotationRow, [string, string]>;
  gameSummary!: Table<GameSummary, string>;
  archives!: Table<ArchiveRow, string>;
  tablebase!: Table<TablebaseRow, string>;
  explanations!: Table<ExplanationRow, [string, number]>;
  meta!: Table<MetaRow, string>;
  studies!: Table<StudyRow, string>;
  puzzleAttempts!: Table<PuzzleAttemptRow, number>;
  puzzleReview!: Table<PuzzleReviewRow, string>;
  ownPuzzleLines!: Table<OwnPuzzleLineRow, string>;
  coach!: Table<CoachRow, string>;
  outbox!: Table<OutboxRow, string>;

  constructor(name = 'margin') {
    super(name);
    this.version(1).stores({
      games: 'id, [source+sourceId], playedAt, timeClass, result, analysedAt, white.name, black.name',
      plies: '[gameId+index], gameId',
      positions: 'fenKey',
      annotations: '[gameId+passId], gameId, passId',
      gameSummary: 'gameId, playedAt, myColor, timeClass',
      archives: 'url, username',
      tablebase: 'fenKey',
      explanations: '[gameId+plyIndex], gameId',
      meta: 'key',
    });
    this.version(2).stores({ studies: 'id, updatedAt' });
    this.version(3).stores({ puzzleAttempts: '++id, puzzleId, at, source', puzzleReview: 'puzzleId, dueAt' });
    this.version(4).stores({ ownPuzzleLines: 'id' });
    this.version(5).stores({ coach: 'gameId' });
    this.version(6)
      .stores({ outbox: 'key, at', puzzleAttempts: '++id, puzzleId, at, source, &uid' })
      .upgrade((tx) =>
        tx
          .table('puzzleAttempts')
          .toCollection()
          .modify((a: PuzzleAttemptRow) => {
            a.uid ??= crypto.randomUUID();
          }),
      );
  }
}

export const db = new MarginDB();
