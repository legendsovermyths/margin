import type { SupabaseClient } from '@supabase/supabase-js';
import type { Game } from '@margin/core/types';
import { buildGame, parsePgnGames } from '@margin/core/chess/pgn';
import type { EngineOutput } from '@margin/core/pipeline/passes';
import {
  REVIEW_FORMAT,
  SYNC_TABLES,
  packJson,
  remoteWins,
  replayRating,
  reviewWins,
  tombstone,
  trimEvals,
  unpackJson,
  type CloudRow,
  type ReviewBundle,
  type ReviewMeta,
  type SyncTable,
  type SyncedSettingKey,
} from '@margin/core/sync/records';
import type { CoachRow, ExplanationRow, MarginDB, OutboxRow, PuzzleAttemptRow, PuzzleReviewRow, StudyRow } from '../db/schema';
import { asRemote } from './tracking';

/** Reads and applies the synced settings, which live outside the database. */
export interface SettingsIO {
  read(): Promise<Partial<Record<SyncedSettingKey, unknown>>>;
  /** Apply values pulled from the cloud, without recording them as local changes. */
  apply(values: Partial<Record<SyncedSettingKey, unknown>>): Promise<void>;
}

const STAMPS_KEY = 'sync.settingsStamps';
const RATING_KEY = 'tactics.rating';
/** Re-read rows this much older than the last pull, so writes that committed late are not missed. */
const SLACK_MS = 10_000;
const PAGE = 500;
const PUSH_BATCH: Partial<Record<SyncTable, number>> = { game_reviews: 8 };

async function settingStamps(db: MarginDB): Promise<Record<string, number>> {
  return ((await db.meta.get(STAMPS_KEY))?.value as Record<string, number> | undefined) ?? {};
}

/** A synced setting changed on this device: remember when, and queue it for upload. */
export async function noteSettingsChange(db: MarginDB, keys: readonly SyncedSettingKey[], at = Date.now()): Promise<void> {
  if (!keys.length) return;
  const stamps = await settingStamps(db);
  for (const k of keys) stamps[k] = at;
  await db.transaction('rw', db.meta, db.outbox, async () => {
    await db.meta.put({ key: STAMPS_KEY, value: stamps });
    await db.outbox.bulkPut(keys.map((k) => ({ key: `settings:${k}`, table: 'settings' as const, id: k, at })));
  });
}

export async function deleteLocalGame(db: MarginDB, id: string): Promise<void> {
  await db.games.delete(id);
  await db.plies.where('gameId').equals(id).delete();
  await db.annotations.where('gameId').equals(id).delete();
  await db.gameSummary.delete(id);
  await db.explanations.where('gameId').equals(id).delete();
  await db.coach.delete(id);
}

export interface SyncResult {
  pushed: number;
  pulled: number;
}

/**
 * Two-way sync between this device's database and the user's rows in Supabase.
 * Pull first (so a deletion elsewhere is not undone by a stale upload), then push.
 */
export class SyncEngine {
  constructor(
    private readonly db: MarginDB,
    private readonly sb: SupabaseClient,
    private readonly userId: string,
    private readonly settings: SettingsIO,
  ) {}

  async sync(): Promise<SyncResult> {
    const pulled = await this.pull();
    const pushed = await this.push();
    return { pushed, pulled };
  }

  // ---------- First sign-in ----------

  /**
   * Queue everything already on this device the first time this user syncs here.
   * Settings go up with the oldest possible time, so values already in the cloud win.
   */
  async seed(): Promise<void> {
    const flag = `sync.seeded.${this.userId}`;
    if (await this.db.meta.get(flag)) return;
    const db = this.db;
    const rows: OutboxRow[] = [];
    const add = (table: SyncTable, id: string, at: number) => rows.push({ key: `${table}:${id}`, table, id, at });
    for (const g of await db.games.toArray()) {
      add('games', g.id, g.importedAt);
      if (g.analysedAt) add('game_reviews', g.id, g.analysedAt);
    }
    for (const s of await db.studies.toArray()) add('studies', s.id, s.updatedAt);
    for (const a of await db.puzzleAttempts.toArray()) if (a.uid) add('puzzle_attempts', a.uid, a.at);
    for (const r of await db.puzzleReview.toArray()) add('puzzle_review', r.puzzleId, r.updatedAt ?? 1);
    for (const l of await db.ownPuzzleLines.toArray()) add('own_puzzle_lines', l.id, 1);
    const stamps = await settingStamps(db);
    for (const k of Object.keys(await this.settings.read())) {
      stamps[k] ??= 1;
      add('settings', k, stamps[k]!);
    }
    await db.transaction('rw', db.outbox, db.meta, async () => {
      // A change already waiting keeps its own time.
      const waiting = new Set((await db.outbox.toArray()).map((o) => o.key));
      await db.outbox.bulkPut(rows.filter((r) => !waiting.has(r.key)));
      await db.meta.put({ key: STAMPS_KEY, value: stamps });
      await db.meta.put({ key: flag, value: Date.now() });
    });
  }

  // ---------- Push ----------

  async push(): Promise<number> {
    let total = 0;
    const settings = await this.settings.read();
    const stamps = await settingStamps(this.db);
    for (;;) {
      const batch = await this.db.outbox.orderBy('at').limit(200).toArray();
      if (!batch.length) break;
      const byTable = new Map<SyncTable, { o: OutboxRow; row: CloudRow }[]>();
      for (const o of batch) {
        const row = await this.build(o, settings, stamps);
        if (!row) continue;
        const list = byTable.get(o.table) ?? [];
        list.push({ o, row });
        byTable.set(o.table, list);
      }
      for (const [table, items] of byTable) {
        const size = PUSH_BATCH[table] ?? 200;
        for (let i = 0; i < items.length; i += size) {
          const chunk = items.slice(i, i + size);
          const { error } = await this.sb.from(table).upsert(
            chunk.map(({ row }) => ({ ...row, user_id: this.userId })),
            { onConflict: 'user_id,id' },
          );
          if (error) throw new Error(`Upload to ${table} failed: ${error.message}`);
          total += chunk.length;
        }
      }
      // Remove what was sent, unless it changed again meanwhile.
      await this.db.transaction('rw', this.db.outbox, async () => {
        for (const o of batch) {
          const cur = await this.db.outbox.get(o.key);
          if (cur && cur.at === o.at) await this.db.outbox.delete(o.key);
        }
      });
    }
    return total;
  }

  /** The cloud row for a queued change, read from the current local state; null to skip it. */
  private async build(o: OutboxRow, settings: Partial<Record<SyncedSettingKey, unknown>>, stamps: Record<string, number>): Promise<CloudRow | null> {
    const db = this.db;
    const row = (data: unknown, at: number, blob?: string): CloudRow => ({ id: o.id, data, blob: blob ?? null, client_updated_at: Math.round(at), deleted: false });
    switch (o.table) {
      case 'settings':
        return o.id in settings ? row({ value: settings[o.id as SyncedSettingKey] }, stamps[o.id] ?? o.at) : null;
      case 'games': {
        const g = await db.games.get(o.id);
        if (!g) return tombstone(o.id, o.at);
        const { analysedAt: _a, analysedWith: _w, ...data } = g;
        // The import time, so a game deleted elsewhere later is not brought back by an old copy.
        return row(data, g.importedAt);
      }
      case 'game_reviews':
        return this.buildReview(o);
      case 'studies': {
        const s = await db.studies.get(o.id);
        return s ? row(s, s.updatedAt) : tombstone(o.id, o.at);
      }
      case 'puzzle_attempts': {
        const a = await db.puzzleAttempts.where('uid').equals(o.id).first();
        if (!a) return null;
        const { id: _local, ...data } = a;
        return row(data, a.at);
      }
      case 'puzzle_review': {
        const r = await db.puzzleReview.get(o.id);
        return r ? row(r, r.updatedAt ?? o.at) : tombstone(o.id, o.at);
      }
      case 'own_puzzle_lines': {
        const l = await db.ownPuzzleLines.get(o.id);
        return l ? row(l, o.at) : null;
      }
    }
  }

  private async buildReview(o: OutboxRow): Promise<CloudRow | null> {
    const db = this.db;
    const game = await db.games.get(o.id);
    if (!game) return tombstone(o.id, o.at);
    if (!game.analysedAt) return null;
    const rows = await db.annotations.where('gameId').equals(o.id).toArray();
    if (!rows.length) return null;
    const coach = await db.coach.get(o.id);
    const bundle: ReviewBundle = {
      format: REVIEW_FORMAT,
      gameId: o.id,
      analysedAt: game.analysedAt,
      analysedWith: game.analysedWith,
      annotations: rows.map((r) => ({
        passId: r.passId,
        passVersion: r.passVersion,
        stamp: r.stamp,
        data: r.passId === 'engine' ? { ...(r.data as EngineOutput), evals: trimEvals((r.data as EngineOutput).evals) } : r.data,
      })),
      summary: await db.gameSummary.get(o.id),
      coach,
      explanations: await db.explanations.where('gameId').equals(o.id).toArray(),
    };
    const meta: ReviewMeta = { format: REVIEW_FORMAT, analysedAt: game.analysedAt, analysedWith: game.analysedWith, coachAt: coach?.createdAt };
    return {
      id: o.id,
      data: meta,
      blob: await packJson(bundle),
      client_updated_at: Math.max(game.analysedAt, coach?.createdAt ?? 0),
      deleted: false,
    };
  }

  // ---------- Pull ----------

  async pull(): Promise<number> {
    let total = 0;
    let newAttempts = 0;
    for (const table of SYNC_TABLES) {
      const cursorKey = `sync.cursor.${this.userId}.${table}`;
      const cursor = (await this.db.meta.get(cursorKey))?.value as string | undefined;
      const since = new Date(cursor ? Date.parse(cursor) - SLACK_MS : 0).toISOString();
      // Review bundles are fetched one by one, and only when they win.
      const columns = table === 'game_reviews' ? 'id,data,client_updated_at,deleted,updated_at' : 'id,data,blob,client_updated_at,deleted,updated_at';
      let latest = cursor;
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await this.sb
          .from(table)
          .select(columns)
          .eq('user_id', this.userId)
          .gte('updated_at', since)
          .order('updated_at')
          .order('id')
          .range(from, from + PAGE - 1);
        if (error) throw new Error(`Download from ${table} failed: ${error.message}`);
        const rows = (data ?? []) as unknown as CloudRow[];
        for (const r of rows) {
          // A newer local change still waiting to upload wins (it may be a deletion).
          const pending = await this.db.outbox.get(`${table}:${r.id}`);
          const n = pending && pending.at >= Number(r.client_updated_at) ? 0 : await this.apply(table, r);
          total += n;
          if (table === 'puzzle_attempts') newAttempts += n;
          if (r.updated_at && (!latest || r.updated_at > latest)) latest = r.updated_at;
        }
        if (rows.length < PAGE) break;
      }
      if (latest && latest !== cursor) await this.db.meta.put({ key: cursorKey, value: latest });
    }
    if (newAttempts) await this.replayRating();
    return total;
  }

  /** Apply one pulled row; returns 1 when it changed something here. */
  private async apply(table: SyncTable, r: CloudRow): Promise<number> {
    const db = this.db;
    const at = Number(r.client_updated_at);
    switch (table) {
      case 'settings': {
        const stamps = await settingStamps(db);
        if (r.deleted || !remoteWins(at, stamps[r.id])) return 0;
        await this.settings.apply({ [r.id]: (r.data as { value: unknown }).value });
        stamps[r.id] = at;
        await db.meta.put({ key: STAMPS_KEY, value: stamps });
        return 1;
      }
      case 'games': {
        const local = await db.games.get(r.id);
        if (r.deleted) {
          if (!local || local.importedAt > at) return 0;
          await asRemote(db, [db.games, db.plies, db.annotations, db.gameSummary, db.explanations, db.coach], () => deleteLocalGame(db, r.id));
          return 1;
        }
        const g = r.data as Game;
        if (local) {
          if (!g.myColor || local.myColor === g.myColor) return 0;
          await asRemote(db, [db.games], () => db.games.update(r.id, { myColor: g.myColor }));
          return 1;
        }
        const parsed = parsePgnGames(g.pgn)[0];
        if (!parsed) return 0;
        const { plies } = buildGame(parsed, { source: g.source, sourceId: g.sourceId, pgn: g.pgn });
        await asRemote(db, [db.games, db.plies], async () => {
          await db.games.put(g);
          await db.plies.bulkPut(plies.map((p) => ({ ...p, gameId: g.id })));
        });
        return 1;
      }
      case 'game_reviews': {
        if (r.deleted) return 0;
        const local = await db.games.get(r.id);
        if (!local) return 0;
        const meta = r.data as ReviewMeta;
        const coachAt = (await db.coach.get(r.id))?.createdAt;
        if (!reviewWins(meta, { analysedAt: local.analysedAt, coachAt })) return 0;
        const { data, error } = await this.sb.from('game_reviews').select('blob').eq('user_id', this.userId).eq('id', r.id).single();
        if (error || !data?.blob) return 0;
        const b = await unpackJson<ReviewBundle>(data.blob as string);
        await asRemote(db, [db.games, db.annotations, db.gameSummary, db.coach, db.explanations], async () => {
          await db.annotations.where('gameId').equals(r.id).delete();
          const now = Date.now();
          await db.annotations.bulkPut(b.annotations.map((a) => ({ gameId: r.id, passId: a.passId, passVersion: a.passVersion, stamp: a.stamp, data: a.data, createdAt: now })));
          if (b.summary) await db.gameSummary.put(b.summary as never);
          if (b.coach) await db.coach.put(b.coach as CoachRow);
          await db.explanations.where('gameId').equals(r.id).delete();
          if (b.explanations?.length) await db.explanations.bulkPut(b.explanations as ExplanationRow[]);
          await db.games.update(r.id, { analysedAt: b.analysedAt, analysedWith: b.analysedWith });
        });
        return 1;
      }
      case 'studies': {
        const local = await db.studies.get(r.id);
        if (!remoteWins(at, local?.updatedAt)) return 0;
        if (r.deleted) {
          if (!local) return 0;
          await asRemote(db, [db.studies], () => db.studies.delete(r.id));
        } else {
          await asRemote(db, [db.studies], () => db.studies.put(r.data as StudyRow));
        }
        return 1;
      }
      case 'puzzle_attempts': {
        if (r.deleted || (await db.puzzleAttempts.where('uid').equals(r.id).count())) return 0;
        const { id: _drop, ...attempt } = r.data as PuzzleAttemptRow;
        await asRemote(db, [db.puzzleAttempts], () => db.puzzleAttempts.add({ ...attempt, uid: r.id }));
        return 1;
      }
      case 'puzzle_review': {
        const local = await db.puzzleReview.get(r.id);
        if (!remoteWins(at, local?.updatedAt)) return 0;
        if (r.deleted) {
          if (!local) return 0;
          await asRemote(db, [db.puzzleReview], () => db.puzzleReview.delete(r.id));
        } else {
          await asRemote(db, [db.puzzleReview], () => db.puzzleReview.put({ ...(r.data as PuzzleReviewRow), updatedAt: at }));
        }
        return 1;
      }
      case 'own_puzzle_lines': {
        if (r.deleted || (await db.ownPuzzleLines.get(r.id))) return 0;
        await asRemote(db, [db.ownPuzzleLines], () => db.ownPuzzleLines.put(r.data as never));
        return 1;
      }
    }
  }

  /** Attempts arrived from another device: the rating is the replay of the whole history. */
  private async replayRating(): Promise<void> {
    const attempts = await this.db.puzzleAttempts.toArray();
    await this.db.meta.put({ key: RATING_KEY, value: replayRating(attempts) });
  }
}
