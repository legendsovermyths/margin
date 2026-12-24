import Dexie, { type Table } from 'dexie';
import type { Game, Ply, PositionRecord } from '@margin/core/types';
import { CACHE_KEYS } from '@margin/app/db/rows';
import type { GameSummary } from '@margin/core/pipeline/passes';

export type {
  AnnotationRow,
  ArchiveRow,
  TablebaseRow,
  MetaRow,
  StudyChapter,
  StudyRow,
  OwnPuzzleLineRow,
  PuzzleAttemptRow,
  PuzzleReviewRow,
  RecapRow,
  StudyReviewRow,
  OutboxRow,
} from '@margin/app/db/rows';
import type {
  AnnotationRow,
  ArchiveRow,
  TablebaseRow,
  MetaRow,
  StudyRow,
  OwnPuzzleLineRow,
  PuzzleAttemptRow,
  PuzzleReviewRow,
  RecapRow,
  StudyReviewRow,
  OutboxRow,
} from '@margin/app/db/rows';

export class MarginDB extends Dexie {
  games!: Table<Game, string>;
  plies!: Table<Ply, [string, number]>;
  positions!: Table<PositionRecord, string>;
  annotations!: Table<AnnotationRow, [string, string]>;
  gameSummary!: Table<GameSummary, string>;
  archives!: Table<ArchiveRow, string>;
  tablebase!: Table<TablebaseRow, string>;
  meta!: Table<MetaRow, string>;
  studies!: Table<StudyRow, string>;
  puzzleAttempts!: Table<PuzzleAttemptRow, number>;
  puzzleReview!: Table<PuzzleReviewRow, string>;
  ownPuzzleLines!: Table<OwnPuzzleLineRow, string>;
  outbox!: Table<OutboxRow, string>;
  recaps!: Table<RecapRow, string>;
  studyReview!: Table<StudyReviewRow, string>;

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
    // Rephrased explanations went with the second explanation text.
    this.version(7).stores({ explanations: null });
    // "My games" looks up the moves played from a position.
    this.version(8).stores({ plies: '[gameId+index], gameId, [fenKeyBefore+uci]' });
    this.version(9).stores({ studyReview: 'id, studyId, dueAt' });
    // The coach's stories and comments gave way to a short recap.
    this.version(10).stores({ coach: null, recaps: 'gameId' });
  }
}

export const db = new MarginDB();

/**
 * Empty the caches once when their keys have changed. Run at start, on its own:
 * a live query may be what opens the database, and it can't write.
 */
export async function clearOldCaches(d: MarginDB = db): Promise<void> {
  if ((await d.meta.get(CACHE_KEYS.key))?.value === CACHE_KEYS.value) return;
  await d.transaction('rw', d.positions, d.tablebase, d.meta, async () => {
    await d.positions.clear();
    await d.tablebase.clear();
    await d.meta.put(CACHE_KEYS);
  });
}
