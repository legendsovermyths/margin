import type { Color, EngineEval, Game, MoveClass, Ply } from '@margin/core/types';
import { briefOf, type GameBrief, type MyGamesSource } from '@margin/core/openings/myGames';
import type { GameSummary } from '@margin/core/pipeline/passes';
import type { AnnotationStore } from '@margin/core/pipeline/types';
import type { Kept, KeptKey, ReviewBundle, SyncTable } from '@margin/core/sync/records';
import type {
  AnnotationRow,
  ArchiveRow,
  OutboxRow,
  OwnPuzzleLineRow,
  PuzzleAttemptRow,
  PuzzleReviewRow,
  RecapRow,
  StudyReviewRow,
  StudyRow,
  TablebaseRow,
} from './rows';
import type { SqlDb, SqlExecutor, SqlValue } from './sql';
import { CACHE_KEYS } from './rows';
import { outboxRow, type ReviewParts, type SyncStore } from '../sync/store';

/** Each entry upgrades the schema by one version (PRAGMA user_version). */
const MIGRATIONS: string[][] = [
  [
    'CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
    'CREATE TABLE outbox (key TEXT PRIMARY KEY, tbl TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL)',
    'CREATE INDEX outbox_at ON outbox (at)',
    'CREATE TABLE games (id TEXT PRIMARY KEY, played_at INTEGER NOT NULL, analysed_at INTEGER, doc TEXT NOT NULL)',
    'CREATE INDEX games_played ON games (played_at)',
    'CREATE TABLE plies (game_id TEXT NOT NULL, idx INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (game_id, idx)) WITHOUT ROWID',
    'CREATE TABLE annotations (game_id TEXT NOT NULL, pass_id TEXT NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (game_id, pass_id)) WITHOUT ROWID',
    'CREATE TABLE game_summary (game_id TEXT PRIMARY KEY, doc TEXT NOT NULL)',
    'CREATE TABLE explanations (game_id TEXT NOT NULL, ply INTEGER NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (game_id, ply)) WITHOUT ROWID',
    'CREATE TABLE coach (game_id TEXT PRIMARY KEY, doc TEXT NOT NULL)',
    'CREATE TABLE studies (id TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, doc TEXT NOT NULL)',
    'CREATE TABLE puzzle_attempts (seq INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, puzzle_id TEXT NOT NULL, at INTEGER NOT NULL, source TEXT NOT NULL, doc TEXT NOT NULL)',
    'CREATE INDEX puzzle_attempts_at ON puzzle_attempts (at)',
    'CREATE TABLE puzzle_review (puzzle_id TEXT PRIMARY KEY, due_at INTEGER NOT NULL, doc TEXT NOT NULL)',
    'CREATE INDEX puzzle_review_due ON puzzle_review (due_at)',
    'CREATE TABLE own_puzzle_lines (id TEXT PRIMARY KEY, doc TEXT NOT NULL)',
    'CREATE TABLE positions (fen_key TEXT PRIMARY KEY, doc TEXT NOT NULL)',
    'CREATE TABLE archives (url TEXT PRIMARY KEY, doc TEXT NOT NULL)',
    'CREATE TABLE tablebase (fen_key TEXT PRIMARY KEY, doc TEXT NOT NULL)',
  ],
  // Rephrased explanations went with the second explanation text.
  ['DROP TABLE explanations'],
  // "My games" looks up the moves played from a position.
  ["CREATE INDEX plies_position ON plies (json_extract(doc, '$.fenKeyBefore'), json_extract(doc, '$.uci'))"],
  // When missed study positions come back.
  ['CREATE TABLE study_review (id TEXT PRIMARY KEY, study_id TEXT NOT NULL, chapter_id TEXT NOT NULL, due_at INTEGER NOT NULL, doc TEXT NOT NULL)'],
  // The coach's stories and comments gave way to a short recap.
  ['DROP TABLE coach', 'CREATE TABLE recap (game_id TEXT PRIMARY KEY, doc TEXT NOT NULL)'],
];

const json = (v: unknown) => JSON.stringify(v);
function docs<T>(rows: Record<string, SqlValue>[]): T[] {
  return rows.map((r) => JSON.parse(r.doc as string) as T);
}
async function one<T>(x: SqlExecutor, sql: string, params: SqlValue[]): Promise<T | undefined> {
  return docs<T>((await x.execute(sql, params)).rows)[0];
}

export interface SqlStoreOptions {
  /** Ids for puzzle attempts (stable across devices). */
  uuid?: () => string;
  now?: () => number;
}

/**
 * The phone's database on SQLite. Records are stored as JSON documents with
 * the columns the app queries on. Every local change to synced data queues
 * its outbox row in the same transaction; `remote…` writes (from the cloud)
 * do not.
 */
export class SqlStore implements SyncStore {
  private readonly uuid: () => string;
  private readonly now: () => number;
  /** Called after a local change to synced data commits. */
  onLocalChange: () => void = () => {};

  private readonly db: SqlDb;
  private readonly listeners = new Set<(tables: ReadonlySet<string>) => void>();

  private constructor(db: SqlDb, opts: SqlStoreOptions) {
    this.db = notifying(db, (tables) => {
      if (tables.has('games')) this.briefs = undefined;
      this.listeners.forEach((l) => l(tables));
    });
    this.uuid = opts.uuid ?? (() => globalThis.crypto.randomUUID());
    this.now = opts.now ?? Date.now;
  }

  /** Called with the tables written by each committed change (local or pulled), and `meta:<key>` for rows of meta. */
  subscribe(cb: (tables: ReadonlySet<string>) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  static async open(db: SqlDb, opts: SqlStoreOptions = {}): Promise<SqlStore> {
    const version = Number((await db.execute('PRAGMA user_version')).rows[0]?.user_version ?? 0);
    for (let v = version; v < MIGRATIONS.length; v++) {
      await db.transaction(async (tx) => {
        for (const stmt of MIGRATIONS[v]!) await tx.execute(stmt);
        await tx.execute(`PRAGMA user_version = ${v + 1}`);
      });
    }
    const store = new SqlStore(db, opts);
    if ((await store.getMeta(CACHE_KEYS.key)) !== CACHE_KEYS.value) {
      await db.transaction(async (tx) => {
        await tx.execute('DELETE FROM positions');
        await tx.execute('DELETE FROM tablebase');
      });
      await store.putMeta(CACHE_KEYS.key, CACHE_KEYS.value);
    }
    return store;
  }

  private async tracked<T>(fn: (tx: SqlExecutor, mark: (table: SyncTable, id: string, at?: number) => void) => Promise<T>): Promise<T> {
    let marked = false;
    const out = await this.db.transaction(async (tx) => {
      const marks = new Map<string, OutboxRow>();
      const r = await fn(tx, (table, id, at = this.now()) => {
        const o = outboxRow(table, id, at);
        marks.set(o.key, o);
      });
      for (const o of marks.values()) await putOutbox(tx, o);
      marked = marks.size > 0;
      return r;
    });
    if (marked) this.onLocalChange();
    return out;
  }

  // ---------- Meta and outbox ----------

  async getMeta<T>(key: string): Promise<T | undefined> {
    const r = (await this.db.execute('SELECT value FROM meta WHERE key = ?', [key])).rows[0];
    return r ? (JSON.parse(r.value as string) as T) : undefined;
  }
  async putMeta(key: string, value: unknown): Promise<void> {
    await this.db.execute('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, json(value)]);
  }

  /** Save where you are in training, to be synced (KEPT_RECORDS). */
  keep(key: KeptKey, value: unknown, at: number): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await tx.execute('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, json({ at, value } satisfies Kept)]);
      mark('settings', key, at);
    });
  }

  async outboxBatch(limit: number, except: ReadonlySet<string> = new Set()): Promise<OutboxRow[]> {
    const skip = [...except];
    return (await this.db.execute(`SELECT * FROM outbox WHERE tbl NOT IN (${skip.map(() => '?').join(',')}) ORDER BY at, key LIMIT ?`, [...skip, limit])).rows.map(toOutbox);
  }
  async outboxGet(key: string): Promise<OutboxRow | undefined> {
    const r = (await this.db.execute('SELECT * FROM outbox WHERE key = ?', [key])).rows[0];
    return r ? toOutbox(r) : undefined;
  }
  async outboxPut(rows: OutboxRow[], opts?: { keepWaiting?: boolean }): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const o of rows) {
        if (opts?.keepWaiting) await tx.execute('INSERT OR IGNORE INTO outbox (key, tbl, id, at) VALUES (?, ?, ?, ?)', [o.key, o.table, o.id, o.at]);
        else await putOutbox(tx, o);
      }
    });
  }
  async outboxSent(rows: OutboxRow[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const o of rows) await tx.execute('DELETE FROM outbox WHERE key = ? AND at = ?', [o.key, o.at]);
    });
  }
  async outboxCount(): Promise<number> {
    return Number((await this.db.execute('SELECT count(*) AS n FROM outbox')).rows[0]!.n);
  }

  // ---------- Games ----------

  getGame(id: string): Promise<Game | undefined> {
    return one<Game>(this.db, 'SELECT doc FROM games WHERE id = ?', [id]);
  }
  async allGames(): Promise<Game[]> {
    return docs<Game>((await this.db.execute('SELECT doc FROM games ORDER BY played_at DESC')).rows);
  }
  async plies(gameId: string): Promise<Ply[]> {
    return docs<Ply>((await this.db.execute('SELECT doc FROM plies WHERE game_id = ? ORDER BY idx', [gameId])).rows);
  }

  /** The library as "My games" reads it. */
  readonly myGames: MyGamesSource = {
    playedAt: async (fenKey) =>
      (await this.db.execute("SELECT game_id, idx, json_extract(doc, '$.uci') AS uci FROM plies WHERE json_extract(doc, '$.fenKeyBefore') = ?", [fenKey])).rows.map((r) => ({
        gameId: r.game_id as string,
        index: Number(r.idx),
        uci: r.uci as string,
      })),
    games: () => (this.briefs ??= this.allGames().then((games) => new Map(games.map((g) => [g.id, briefOf(g)])))),
    grades: async (moves) => {
      const out: (MoveClass | undefined)[] = [];
      for (const m of moves) {
        const r = await this.db.execute("SELECT json_extract(doc, ?) AS cls FROM annotations WHERE game_id = ? AND pass_id = 'classify'", [`$.data.moves[${Math.trunc(m.index)}].cls`, m.gameId]);
        out.push((r.rows[0]?.cls as MoveClass | null | undefined) ?? undefined);
      }
      return out;
    },
  };
  /** Kept until a game changes, so stepping through moves doesn't read the library each time. */
  private briefs: Promise<ReadonlyMap<string, GameBrief>> | undefined;

  /** Save imported games; known games only gain a missing colour. Returns how many were new. */
  saveGames(items: { game: Game; plies: Ply[] }[]): Promise<number> {
    return this.tracked(async (tx, mark) => {
      let added = 0;
      for (const { game, plies } of items) {
        const existing = await one<Game>(tx, 'SELECT doc FROM games WHERE id = ?', [game.id]);
        if (existing) {
          if (!existing.myColor && game.myColor) {
            await writeGame(tx, { ...existing, myColor: game.myColor });
            mark('games', game.id);
          }
          continue;
        }
        await writeGame(tx, game);
        await writePlies(tx, plies);
        mark('games', game.id);
        added++;
      }
      return added;
    });
  }

  deleteGame(id: string): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await deleteGameRows(tx, id);
      mark('games', id);
      mark('game_reviews', id);
    });
  }

  /** A finished analysis: its summary, and the game marked as analysed. */
  markAnalysed(gameId: string, summary: GameSummary | undefined, preset: Game['analysedWith']): Promise<void> {
    return this.tracked(async (tx, mark) => {
      const game = await one<Game>(tx, 'SELECT doc FROM games WHERE id = ?', [gameId]);
      if (!game) return;
      if (summary) await tx.execute('INSERT OR REPLACE INTO game_summary (game_id, doc) VALUES (?, ?)', [gameId, json(summary)]);
      await writeGame(tx, { ...game, analysedAt: this.now(), analysedWith: preset });
      mark('game_reviews', gameId);
    });
  }

  async summaries(): Promise<GameSummary[]> {
    return docs<GameSummary>((await this.db.execute('SELECT doc FROM game_summary')).rows);
  }

  /** Summaries completed from what their reviews stored: every device works them out itself, so they aren't changes to sync. */
  async completeSummaries(batch: readonly (Partial<GameSummary> & Pick<GameSummary, 'gameId'>)[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const s of batch) {
        const now = await one<GameSummary>(tx, 'SELECT doc FROM game_summary WHERE game_id = ?', [s.gameId]);
        if (now && !now.play) await tx.execute('UPDATE game_summary SET doc = ? WHERE game_id = ?', [json({ ...now, ...s }), s.gameId]);
      }
    });
  }

  putRecap(row: RecapRow): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await tx.execute('INSERT OR REPLACE INTO recap (game_id, doc) VALUES (?, ?)', [row.gameId, json(row)]);
      mark('game_reviews', row.gameId);
    });
  }
  getRecap(gameId: string): Promise<RecapRow | undefined> {
    return one<RecapRow>(this.db, 'SELECT doc FROM recap WHERE game_id = ?', [gameId]);
  }

  async reviewParts(gameId: string): Promise<ReviewParts> {
    const [annotations, summary, recap] = await Promise.all([
      this.annotations(gameId),
      one<GameSummary>(this.db, 'SELECT doc FROM game_summary WHERE game_id = ?', [gameId]),
      this.getRecap(gameId),
    ]);
    return { annotations, summary, recap };
  }

  async remotePutGame(game: Game, plies: Ply[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await writeGame(tx, game);
      await writePlies(tx, plies);
    });
  }
  async remoteSetMyColor(gameId: string, color: Color): Promise<void> {
    await this.db.transaction(async (tx) => {
      const game = await one<Game>(tx, 'SELECT doc FROM games WHERE id = ?', [gameId]);
      if (game) await writeGame(tx, { ...game, myColor: color });
    });
  }
  async remoteDeleteGame(gameId: string): Promise<void> {
    await this.db.transaction((tx) => deleteGameRows(tx, gameId));
  }
  async remotePutReview(gameId: string, b: ReviewBundle): Promise<void> {
    await this.db.transaction(async (tx) => {
      const game = await one<Game>(tx, 'SELECT doc FROM games WHERE id = ?', [gameId]);
      if (!game) return;
      await tx.execute('DELETE FROM annotations WHERE game_id = ?', [gameId]);
      const now = this.now();
      for (const a of b.annotations) {
        const row: AnnotationRow = { gameId, passId: a.passId, passVersion: a.passVersion, stamp: a.stamp, data: a.data, createdAt: now };
        await tx.execute('INSERT INTO annotations (game_id, pass_id, doc) VALUES (?, ?, ?)', [gameId, a.passId, json(row)]);
      }
      if (b.summary) await tx.execute('INSERT OR REPLACE INTO game_summary (game_id, doc) VALUES (?, ?)', [gameId, json(b.summary)]);
      if (b.recap) await tx.execute('INSERT OR REPLACE INTO recap (game_id, doc) VALUES (?, ?)', [gameId, json(b.recap)]);
      await writeGame(tx, { ...game, analysedAt: b.analysedAt, analysedWith: b.analysedWith as Game['analysedWith'] });
    });
  }

  // ---------- Analysis caches ----------

  async annotations(gameId: string): Promise<AnnotationRow[]> {
    return docs<AnnotationRow>((await this.db.execute('SELECT doc FROM annotations WHERE game_id = ?', [gameId])).rows);
  }

  /** Pass outputs for the analysis pipeline. */
  readonly annotationStore: AnnotationStore = {
    load: async (gameId, passId) => {
      const row = await one<AnnotationRow>(this.db, 'SELECT doc FROM annotations WHERE game_id = ? AND pass_id = ?', [gameId, passId]);
      return row ? { stamp: row.stamp, data: row.data } : undefined;
    },
    save: async (gameId, passId, version, stamp, data) => {
      const row: AnnotationRow = { gameId, passId, passVersion: version, stamp, data, createdAt: this.now() };
      await this.db.execute('INSERT OR REPLACE INTO annotations (game_id, pass_id, doc) VALUES (?, ?, ?)', [gameId, passId, json(row)]);
    },
  };

  async cachedEvals(fenKeys: string[]): Promise<Map<string, EngineEval[]>> {
    const out = new Map<string, EngineEval[]>();
    for (let i = 0; i < fenKeys.length; i += 500) {
      const chunk = fenKeys.slice(i, i + 500);
      const res = await this.db.execute(`SELECT fen_key, doc FROM positions WHERE fen_key IN (${chunk.map(() => '?').join(',')})`, chunk);
      for (const r of res.rows) out.set(r.fen_key as string, JSON.parse(r.doc as string) as EngineEval[]);
    }
    return out;
  }

  /** Keep the three most thorough evaluations per position. */
  async storeEval(fenKey: string, ev: EngineEval): Promise<void> {
    await this.db.transaction(async (tx) => {
      const prev = (await one<EngineEval[]>(tx, 'SELECT doc FROM positions WHERE fen_key = ?', [fenKey])) ?? [];
      const evals = prev.filter((e) => !(e.version === ev.version && json(e.limits) === json(ev.limits)));
      evals.push(ev);
      evals.sort((a, b) => (b.limits.nodes ?? b.depth * 1e5) - (a.limits.nodes ?? a.depth * 1e5));
      await tx.execute('INSERT OR REPLACE INTO positions (fen_key, doc) VALUES (?, ?)', [fenKey, json(evals.slice(0, 3))]);
    });
  }

  getArchive(url: string): Promise<ArchiveRow | undefined> {
    return one<ArchiveRow>(this.db, 'SELECT doc FROM archives WHERE url = ?', [url]);
  }
  async putArchive(row: ArchiveRow): Promise<void> {
    await this.db.execute('INSERT OR REPLACE INTO archives (url, doc) VALUES (?, ?)', [row.url, json(row)]);
  }
  getTablebase(fenKey: string): Promise<TablebaseRow | undefined> {
    return one<TablebaseRow>(this.db, 'SELECT doc FROM tablebase WHERE fen_key = ?', [fenKey]);
  }
  async putTablebase(row: TablebaseRow): Promise<void> {
    await this.db.execute('INSERT OR REPLACE INTO tablebase (fen_key, doc) VALUES (?, ?)', [row.fenKey, json(row)]);
  }

  // ---------- Studies ----------

  getStudy(id: string): Promise<StudyRow | undefined> {
    return one<StudyRow>(this.db, 'SELECT doc FROM studies WHERE id = ?', [id]);
  }
  async allStudies(): Promise<StudyRow[]> {
    return docs<StudyRow>((await this.db.execute('SELECT doc FROM studies ORDER BY updated_at DESC')).rows);
  }
  putStudy(s: StudyRow): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await writeStudy(tx, s);
      mark('studies', s.id);
    });
  }
  deleteStudy(id: string): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await tx.execute('DELETE FROM studies WHERE id = ?', [id]);
      mark('studies', id);
      await dropReviews(tx, id, undefined, mark);
    });
  }
  /** Forget the practice schedule of a chapter that was deleted. */
  deleteChapterReviews(studyId: string, chapterId: string): Promise<void> {
    return this.tracked((tx, mark) => dropReviews(tx, studyId, chapterId, mark));
  }
  async remotePutStudy(s: StudyRow): Promise<void> {
    await writeStudy(this.db, s);
  }
  async remoteDeleteStudy(id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute('DELETE FROM studies WHERE id = ?', [id]);
      await dropReviews(tx, id);
    });
  }

  getStudyReview(id: string): Promise<StudyReviewRow | undefined> {
    return one<StudyReviewRow>(this.db, 'SELECT doc FROM study_review WHERE id = ?', [id]);
  }
  async allStudyReviews(): Promise<StudyReviewRow[]> {
    return docs<StudyReviewRow>((await this.db.execute('SELECT doc FROM study_review ORDER BY due_at')).rows);
  }
  putStudyReview(r: StudyReviewRow): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await writeStudyReview(tx, { ...r, updatedAt: this.now() });
      mark('study_review', r.id);
    });
  }
  deleteStudyReview(id: string): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await tx.execute('DELETE FROM study_review WHERE id = ?', [id]);
      mark('study_review', id);
    });
  }
  async remotePutStudyReview(r: StudyReviewRow): Promise<void> {
    await writeStudyReview(this.db, r);
  }
  async remoteDeleteStudyReview(id: string): Promise<void> {
    await this.db.execute('DELETE FROM study_review WHERE id = ?', [id]);
  }

  // ---------- Puzzles ----------

  attemptByUid(uid: string): Promise<PuzzleAttemptRow | undefined> {
    return one<PuzzleAttemptRow>(this.db, 'SELECT doc FROM puzzle_attempts WHERE uid = ?', [uid]);
  }
  async allAttempts(): Promise<PuzzleAttemptRow[]> {
    return docs<PuzzleAttemptRow>((await this.db.execute('SELECT doc FROM puzzle_attempts ORDER BY at, seq')).rows);
  }
  /** Record an attempt; it gets a uid that identifies it on every device. */
  addAttempt(a: PuzzleAttemptRow): Promise<PuzzleAttemptRow> {
    return this.tracked(async (tx, mark) => {
      const row = { ...a, uid: a.uid ?? this.uuid() };
      await insertAttempt(tx, row);
      mark('puzzle_attempts', row.uid);
      return row;
    });
  }
  async remoteAddAttempt(a: PuzzleAttemptRow): Promise<void> {
    await insertAttempt(this.db, a);
  }

  getPuzzleReview(puzzleId: string): Promise<PuzzleReviewRow | undefined> {
    return one<PuzzleReviewRow>(this.db, 'SELECT doc FROM puzzle_review WHERE puzzle_id = ?', [puzzleId]);
  }
  async allPuzzleReviews(): Promise<PuzzleReviewRow[]> {
    return docs<PuzzleReviewRow>((await this.db.execute('SELECT doc FROM puzzle_review ORDER BY due_at')).rows);
  }
  putPuzzleReview(r: PuzzleReviewRow): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await writeReview(tx, { ...r, updatedAt: this.now() });
      mark('puzzle_review', r.puzzleId);
    });
  }
  deletePuzzleReview(puzzleId: string): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await tx.execute('DELETE FROM puzzle_review WHERE puzzle_id = ?', [puzzleId]);
      mark('puzzle_review', puzzleId);
    });
  }
  async remotePutPuzzleReview(r: PuzzleReviewRow): Promise<void> {
    await writeReview(this.db, r);
  }
  async remoteDeletePuzzleReview(puzzleId: string): Promise<void> {
    await this.db.execute('DELETE FROM puzzle_review WHERE puzzle_id = ?', [puzzleId]);
  }

  getOwnLine(id: string): Promise<OwnPuzzleLineRow | undefined> {
    return one<OwnPuzzleLineRow>(this.db, 'SELECT doc FROM own_puzzle_lines WHERE id = ?', [id]);
  }
  async allOwnLines(): Promise<OwnPuzzleLineRow[]> {
    return docs<OwnPuzzleLineRow>((await this.db.execute('SELECT doc FROM own_puzzle_lines')).rows);
  }
  putOwnLine(l: OwnPuzzleLineRow): Promise<void> {
    return this.tracked(async (tx, mark) => {
      await tx.execute('INSERT OR REPLACE INTO own_puzzle_lines (id, doc) VALUES (?, ?)', [l.id, json(l)]);
      mark('own_puzzle_lines', l.id);
    });
  }
  async remotePutOwnLine(l: OwnPuzzleLineRow): Promise<void> {
    await this.db.execute('INSERT OR REPLACE INTO own_puzzle_lines (id, doc) VALUES (?, ?)', [l.id, json(l)]);
  }
}

const WRITE = /^\s*(?:insert(?:\s+or\s+\w+)?\s+into|replace\s+into|update|delete\s+from)\s+(\w+)/i;

/** Report the tables each statement, or each committed transaction, wrote to. */
function notifying(db: SqlDb, emit: (tables: ReadonlySet<string>) => void): SqlDb {
  const tracking = (x: SqlExecutor, touched: Set<string>): SqlExecutor => ({
    async execute(sql, params) {
      const r = await x.execute(sql, params);
      const m = WRITE.exec(sql);
      if (m) touched.add(m[1]!.toLowerCase());
      // Sync writes its bookkeeping to meta all the time, so its rows can be followed one by one.
      if (m?.[1]!.toLowerCase() === 'meta' && params) touched.add(`meta:${params[0]}`);
      return r;
    },
  });
  return {
    async execute(sql, params) {
      const touched = new Set<string>();
      const r = await tracking(db, touched).execute(sql, params);
      if (touched.size) emit(touched);
      return r;
    },
    async transaction(fn) {
      const touched = new Set<string>();
      const r = await db.transaction((tx) => fn(tracking(tx, touched)));
      if (touched.size) emit(touched);
      return r;
    },
  };
}

function toOutbox(r: Record<string, SqlValue>): OutboxRow {
  return { key: r.key as string, table: r.tbl as SyncTable, id: r.id as string, at: Number(r.at) };
}
async function putOutbox(x: SqlExecutor, o: OutboxRow): Promise<void> {
  await x.execute('INSERT OR REPLACE INTO outbox (key, tbl, id, at) VALUES (?, ?, ?, ?)', [o.key, o.table, o.id, o.at]);
}
async function writeGame(x: SqlExecutor, g: Game): Promise<void> {
  await x.execute('INSERT OR REPLACE INTO games (id, played_at, analysed_at, doc) VALUES (?, ?, ?, ?)', [g.id, g.playedAt, g.analysedAt ?? null, json(g)]);
}
async function writePlies(x: SqlExecutor, plies: Ply[]): Promise<void> {
  for (const p of plies) await x.execute('INSERT OR REPLACE INTO plies (game_id, idx, doc) VALUES (?, ?, ?)', [p.gameId, p.index, json(p)]);
}
async function deleteGameRows(x: SqlExecutor, id: string): Promise<void> {
  for (const [table, col] of [
    ['games', 'id'],
    ['plies', 'game_id'],
    ['annotations', 'game_id'],
    ['game_summary', 'game_id'],
    ['recap', 'game_id'],
  ] as const) {
    await x.execute(`DELETE FROM ${table} WHERE ${col} = ?`, [id]);
  }
}
async function writeStudy(x: SqlExecutor, s: StudyRow): Promise<void> {
  await x.execute('INSERT OR REPLACE INTO studies (id, updated_at, doc) VALUES (?, ?, ?)', [s.id, s.updatedAt, json(s)]);
}
async function writeStudyReview(x: SqlExecutor, r: StudyReviewRow): Promise<void> {
  await x.execute('INSERT OR REPLACE INTO study_review (id, study_id, chapter_id, due_at, doc) VALUES (?, ?, ?, ?, ?)', [r.id, r.studyId, r.chapterId, r.dueAt, json(r)]);
}
async function dropReviews(x: SqlExecutor, studyId: string, chapterId?: string, mark?: (table: SyncTable, id: string) => void): Promise<void> {
  const where = chapterId === undefined ? 'study_id = ?' : 'study_id = ? AND chapter_id = ?';
  const params = chapterId === undefined ? [studyId] : [studyId, chapterId];
  for (const r of (await x.execute(`SELECT id FROM study_review WHERE ${where}`, params)).rows) mark?.('study_review', r.id as string);
  await x.execute(`DELETE FROM study_review WHERE ${where}`, params);
}
async function insertAttempt(x: SqlExecutor, a: PuzzleAttemptRow): Promise<void> {
  const { id: _local, ...doc } = a;
  await x.execute('INSERT OR IGNORE INTO puzzle_attempts (uid, puzzle_id, at, source, doc) VALUES (?, ?, ?, ?, ?)', [a.uid!, a.puzzleId, a.at, a.source, json(doc)]);
}
async function writeReview(x: SqlExecutor, r: PuzzleReviewRow): Promise<void> {
  await x.execute('INSERT OR REPLACE INTO puzzle_review (puzzle_id, due_at, doc) VALUES (?, ?, ?)', [r.puzzleId, r.dueAt, json(r)]);
}
