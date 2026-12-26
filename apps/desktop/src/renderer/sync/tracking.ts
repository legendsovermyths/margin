import type { Table, Transaction } from 'dexie';
import type { Kept, KeptKey, SyncTable } from '@margin/core/sync/records';
import type { MarginDB, OutboxRow, PuzzleAttemptRow } from '../db/schema';

/** Transactions that apply pulled changes; their writes are not uploaded again. */
const remote = new WeakSet<Transaction>();

/** Run `fn` in a read-write transaction whose writes came from the cloud. */
export function asRemote<T>(db: MarginDB, tables: Table[], fn: () => Promise<T>): Promise<T> {
  return db.transaction('rw', tables, async (tx) => {
    remote.add(tx);
    return fn();
  });
}

/** What to call after a change, for each database whose changes are recorded. */
const installed = new WeakMap<MarginDB, () => void>();

/**
 * Record every local change to synced data in the outbox, once its transaction
 * commits. The record itself is read again when it is uploaded, so the outbox
 * only needs to know what changed and when.
 */
export function installTracking(db: MarginDB, onChange: () => void = () => {}): void {
  if (installed.has(db)) return;
  installed.set(db, onChange);

  const mark = (tx: Transaction, table: SyncTable, id: string) => {
    if (remote.has(tx)) return;
    const row: OutboxRow = { key: `${table}:${id}`, table, id, at: Date.now() };
    tx.on('complete', () => {
      void db.outbox.put(row).then(onChange);
    });
  };

  db.games.hook('creating', (id, _obj, tx) => mark(tx, 'games', String(id)));
  db.games.hook('updating', (mods, id, _obj, tx) => {
    const keys = Object.keys(mods);
    // Analysis bookkeeping is the review's business, not the game's.
    if (keys.some((k) => k !== 'analysedAt' && k !== 'analysedWith')) mark(tx, 'games', String(id));
    if ((mods as { analysedAt?: number }).analysedAt) mark(tx, 'game_reviews', String(id));
  });
  db.games.hook('deleting', (id, _obj, tx) => {
    mark(tx, 'games', String(id));
    mark(tx, 'game_reviews', String(id));
  });

  db.recaps.hook('creating', (id, _obj, tx) => mark(tx, 'game_reviews', String(id)));
  db.recaps.hook('updating', (_mods, id, _obj, tx) => mark(tx, 'game_reviews', String(id)));

  db.studies.hook('creating', (id, _obj, tx) => mark(tx, 'studies', String(id)));
  db.studies.hook('deleting', (id, _obj, tx) => mark(tx, 'studies', String(id)));
  db.studies.hook('updating', (_mods, id, _obj, tx) => mark(tx, 'studies', String(id)));

  db.puzzleAttempts.hook('creating', (_id, obj: PuzzleAttemptRow, tx) => {
    obj.uid ??= crypto.randomUUID();
    mark(tx, 'puzzle_attempts', obj.uid);
  });

  // Schedules carry their own time of change.
  for (const [name, table] of [
    ['puzzleReview', 'puzzle_review'],
    ['studyReview', 'study_review'],
  ] as const) {
    const t = db[name] as Table<{ updatedAt?: number }, string>;
    t.hook('creating', (id, obj, tx) => {
      if (!remote.has(tx)) obj.updatedAt = Date.now();
      mark(tx, table, String(id));
    });
    t.hook('updating', (_mods, id, _obj, tx) => {
      mark(tx, table, String(id));
      return remote.has(tx) ? undefined : { updatedAt: Date.now() };
    });
    t.hook('deleting', (id, _obj, tx) => mark(tx, table, String(id)));
  }

  db.ownPuzzleLines.hook('creating', (id, _obj, tx) => mark(tx, 'own_puzzle_lines', String(id)));
  db.ownPuzzleLines.hook('updating', (_mods, id, _obj, tx) => mark(tx, 'own_puzzle_lines', String(id)));
}

/** Save where you are in training, to be synced (KEPT_RECORDS). */
export async function keep(db: MarginDB, key: KeptKey, value: unknown, at: number): Promise<void> {
  const onChange = installed.get(db);
  await db.transaction('rw', db.meta, db.outbox, async () => {
    await db.meta.put({ key, value: { at, value } satisfies Kept });
    if (onChange) await db.outbox.put({ key: `settings:${key}`, table: 'settings', id: key, at });
  });
  onChange?.();
}
