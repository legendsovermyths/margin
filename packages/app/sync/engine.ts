import type { SupabaseClient } from '@supabase/supabase-js';
import type { Game } from '@margin/core/types';
import { buildGame, parsePgnGames } from '@margin/core/chess/pgn';
import type { EngineOutput } from '@margin/core/pipeline/passes';
import {
  KEPT_RECORDS,
  LATER_TABLES,
  SYNC_TABLES,
  isKept,
  packJson,
  remoteWins,
  replayRating,
  reviewFormat,
  reviewWins,
  tombstone,
  trimEvals,
  unpackJson,
  type CloudRow,
  type Kept,
  type ReviewBundle,
  type ReviewMeta,
  type SyncTable,
  type SyncedSettingKey,
} from '@margin/core/sync/records';
import { REPORTS_KEY, addReport, reportId, type Report } from '@margin/core/guide/report';
import { mergeDuplicates } from '../library/duplicates';
import { loadReports } from '../review/reports';
import type { OutboxRow, OwnPuzzleLineRow, PuzzleAttemptRow, PuzzleReviewRow, StudyReviewRow, StudyRow } from '../db/rows';
import { outboxRow, type SyncStore } from './store';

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

async function settingStamps(store: SyncStore): Promise<Record<string, number>> {
  return (await store.getMeta<Record<string, number>>(STAMPS_KEY)) ?? {};
}

/** A synced setting changed on this device: remember when, and queue it for upload. */
export async function noteSettingsChange(store: SyncStore, keys: readonly SyncedSettingKey[], at = Date.now()): Promise<void> {
  if (!keys.length) return;
  const stamps = await settingStamps(store);
  for (const k of keys) stamps[k] = at;
  await store.putMeta(STAMPS_KEY, stamps);
  await store.outboxPut(keys.map((k) => outboxRow('settings', k, at)));
}

/** The server has no such table (PostgREST's code, or Postgres's own). */
const noTable = (table: SyncTable, error: { code?: string }) => LATER_TABLES.has(table) && (error.code === 'PGRST205' || error.code === '42P01');

export interface SyncResult {
  pushed: number;
  pulled: number;
}

/**
 * Two-way sync between this device's store and the user's rows in Supabase.
 * Pull first (so a deletion elsewhere is not undone by a stale upload), then push.
 */
export class SyncEngine {
  constructor(
    private readonly store: SyncStore,
    private readonly sb: SupabaseClient,
    private readonly userId: string,
    private readonly settings: SettingsIO,
  ) {}

  /** Later tables this server turned out not to have. Asked again every sync. */
  private readonly missing = new Set<string>();

  async sync(): Promise<SyncResult> {
    this.missing.clear();
    const pulled = await this.pull();
    // The same game may have come in on another device by another way.
    if (pulled) await mergeDuplicates(this.store);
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
    const store = this.store;
    // Reports began to sync later, so devices seeded before that queue theirs once.
    if (!(await store.getMeta(`${flag}.reports`))) {
      await store.outboxPut((await loadReports(store)).map((r) => outboxRow('reports', reportId(r), r.at)), { keepWaiting: true });
      await store.putMeta(`${flag}.reports`, Date.now());
    }
    if (await store.getMeta(flag)) return;
    const rows: OutboxRow[] = [];
    const add = (table: SyncTable, id: string, at: number) => rows.push(outboxRow(table, id, at));
    for (const g of await store.allGames()) {
      add('games', g.id, g.importedAt);
      if (g.analysedAt) add('game_reviews', g.id, g.analysedAt);
    }
    for (const s of await store.allStudies()) add('studies', s.id, s.updatedAt);
    for (const a of await store.allAttempts()) if (a.uid) add('puzzle_attempts', a.uid, a.at);
    for (const r of await store.allPuzzleReviews()) add('puzzle_review', r.puzzleId, r.updatedAt ?? 1);
    for (const r of await store.allStudyReviews()) add('study_review', r.id, r.updatedAt ?? 1);
    for (const l of await store.allOwnLines()) add('own_puzzle_lines', l.id, 1);
    const stamps = await settingStamps(store);
    for (const k of Object.keys(await this.settings.read())) {
      stamps[k] ??= 1;
      add('settings', k, stamps[k]!);
    }
    for (const k of KEPT_RECORDS) {
      const kept = await store.getMeta<Kept>(k);
      if (kept) add('settings', k, kept.at);
    }
    // A change already waiting keeps its own time.
    await store.outboxPut(rows, { keepWaiting: true });
    await store.putMeta(STAMPS_KEY, stamps);
    await store.putMeta(flag, Date.now());
  }

  // ---------- Push ----------

  async push(): Promise<number> {
    let total = 0;
    const settings = await this.settings.read();
    const stamps = await settingStamps(this.store);
    for (;;) {
      const batch = await this.store.outboxBatch(200, this.missing);
      if (!batch.length) break;
      const byTable = new Map<SyncTable, { o: OutboxRow; row: CloudRow }[]>();
      for (const o of batch) {
        const row = await this.build(o, settings, stamps);
        if (!row) continue;
        const list = byTable.get(o.table) ?? [];
        list.push({ o, row });
        byTable.set(o.table, list);
      }
      const held = new Set<OutboxRow>();
      for (const [table, items] of byTable) {
        const size = PUSH_BATCH[table] ?? 200;
        for (let i = 0; i < items.length; i += size) {
          const chunk = items.slice(i, i + size);
          const { error } = await this.sb.from(table).upsert(
            chunk.map(({ row }) => ({ ...row, user_id: this.userId })),
            { onConflict: 'user_id,id' },
          );
          if (error && noTable(table, error)) {
            this.missing.add(table);
            items.forEach(({ o }) => held.add(o));
            break;
          }
          if (error) throw new Error(`Upload to ${table} failed: ${error.message}`);
          total += chunk.length;
        }
      }
      await this.store.outboxSent(batch.filter((o) => !held.has(o)));
    }
    return total;
  }

  /** The cloud row for a queued change, read from the current local state; null to skip it. */
  private async build(o: OutboxRow, settings: Partial<Record<SyncedSettingKey, unknown>>, stamps: Record<string, number>): Promise<CloudRow | null> {
    const store = this.store;
    const row = (data: unknown, at: number, blob?: string): CloudRow => ({ id: o.id, data, blob: blob ?? null, client_updated_at: Math.round(at), deleted: false });
    switch (o.table) {
      case 'settings':
        if (isKept(o.id)) {
          const kept = await store.getMeta<Kept>(o.id);
          return kept ? row({ value: kept.value }, kept.at) : null;
        }
        return o.id in settings ? row({ value: settings[o.id as SyncedSettingKey] }, stamps[o.id] ?? o.at) : null;
      case 'games': {
        const g = await store.getGame(o.id);
        if (!g) return tombstone(o.id, o.at);
        const { analysedAt: _a, analysedWith: _w, ...data } = g;
        // The import time, so a game deleted elsewhere later is not brought back by an old copy.
        return row(data, g.importedAt);
      }
      case 'game_reviews':
        return this.buildReview(o);
      case 'studies': {
        const s = await store.getStudy(o.id);
        return s ? row(s, s.updatedAt) : tombstone(o.id, o.at);
      }
      case 'puzzle_attempts': {
        const a = await store.attemptByUid(o.id);
        if (!a) return null;
        const { id: _local, ...data } = a;
        return row(data, a.at);
      }
      case 'puzzle_review': {
        const r = await store.getPuzzleReview(o.id);
        return r ? row(r, r.updatedAt ?? o.at) : tombstone(o.id, o.at);
      }
      case 'study_review': {
        const r = await store.getStudyReview(o.id);
        return r ? row(r, r.updatedAt ?? o.at) : tombstone(o.id, o.at);
      }
      case 'own_puzzle_lines': {
        const l = await store.getOwnLine(o.id);
        return l ? row(l, o.at) : null;
      }
      case 'reports': {
        const r = (await loadReports(store)).find((x) => reportId(x) === o.id);
        return r ? row(r, r.at) : tombstone(o.id, o.at);
      }
    }
  }

  private async buildReview(o: OutboxRow): Promise<CloudRow | null> {
    const game = await this.store.getGame(o.id);
    if (!game) return tombstone(o.id, o.at);
    if (!game.analysedAt) return null;
    const parts = await this.store.reviewParts(o.id);
    if (!parts.annotations.length) return null;
    const { recap } = parts;
    const format = reviewFormat(parts.annotations);
    const bundle: ReviewBundle = {
      format,
      gameId: o.id,
      analysedAt: game.analysedAt,
      analysedWith: game.analysedWith,
      annotations: parts.annotations.map((r) => ({
        passId: r.passId,
        passVersion: r.passVersion,
        stamp: r.stamp,
        data: r.passId === 'engine' ? { ...(r.data as EngineOutput), evals: trimEvals((r.data as EngineOutput).evals) } : r.data,
      })),
      summary: parts.summary,
      recap,
    };
    const meta: ReviewMeta = { format, analysedAt: game.analysedAt, analysedWith: game.analysedWith, recapAt: recap?.createdAt };
    return {
      id: o.id,
      data: meta,
      blob: await packJson(bundle),
      client_updated_at: Math.max(game.analysedAt, recap?.createdAt ?? 0),
      deleted: false,
    };
  }

  // ---------- Pull ----------

  async pull(): Promise<number> {
    let total = 0;
    let newAttempts = 0;
    for (const table of SYNC_TABLES) {
      const cursorKey = `sync.cursor.${this.userId}.${table}`;
      const cursor = await this.store.getMeta<string>(cursorKey);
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
        if (error && noTable(table, error)) {
          this.missing.add(table);
          break;
        }
        if (error) throw new Error(`Download from ${table} failed: ${error.message}`);
        const rows = (data ?? []) as unknown as CloudRow[];
        for (const r of rows) {
          // A newer local change still waiting to upload wins (it may be a deletion).
          const pending = await this.store.outboxGet(`${table}:${r.id}`);
          const n = pending && pending.at >= Number(r.client_updated_at) ? 0 : await this.apply(table, r);
          total += n;
          if (table === 'puzzle_attempts') newAttempts += n;
          if (r.updated_at && (!latest || r.updated_at > latest)) latest = r.updated_at;
        }
        if (rows.length < PAGE) break;
      }
      if (latest && latest !== cursor) await this.store.putMeta(cursorKey, latest);
    }
    if (newAttempts) await this.replayRating();
    return total;
  }

  /** Apply one pulled row; returns 1 when it changed something here. */
  private async apply(table: SyncTable, r: CloudRow): Promise<number> {
    const store = this.store;
    const at = Number(r.client_updated_at);
    switch (table) {
      case 'settings': {
        if (isKept(r.id)) {
          if (r.deleted || !remoteWins(at, (await store.getMeta<Kept>(r.id))?.at)) return 0;
          await store.putMeta(r.id, { at, value: (r.data as { value: unknown }).value } satisfies Kept);
          return 1;
        }
        const stamps = await settingStamps(store);
        if (r.deleted || !remoteWins(at, stamps[r.id])) return 0;
        await this.settings.apply({ [r.id]: (r.data as { value: unknown }).value });
        stamps[r.id] = at;
        await store.putMeta(STAMPS_KEY, stamps);
        return 1;
      }
      case 'games': {
        const local = await store.getGame(r.id);
        if (r.deleted) {
          if (!local || local.importedAt > at) return 0;
          await store.remoteDeleteGame(r.id);
          return 1;
        }
        const g = r.data as Game;
        if (local) {
          if (!g.myColor || local.myColor === g.myColor) return 0;
          await store.remoteSetMyColor(r.id, g.myColor);
          return 1;
        }
        const parsed = parsePgnGames(g.pgn)[0];
        if (!parsed) return 0;
        const { plies } = buildGame(parsed, { source: g.source, sourceId: g.sourceId, pgn: g.pgn });
        await store.remotePutGame(g, plies.map((p) => ({ ...p, gameId: g.id })));
        return 1;
      }
      case 'game_reviews': {
        if (r.deleted) return 0;
        const local = await store.getGame(r.id);
        if (!local) return 0;
        const meta = r.data as ReviewMeta;
        const parts = local.analysedAt ? await store.reviewParts(r.id) : undefined;
        if (!reviewWins(meta, { format: parts && reviewFormat(parts.annotations), analysedAt: local.analysedAt, recapAt: parts?.recap?.createdAt })) return 0;
        const { data, error } = await this.sb.from('game_reviews').select('blob').eq('user_id', this.userId).eq('id', r.id).single();
        if (error || !data?.blob) return 0;
        await store.remotePutReview(r.id, await unpackJson<ReviewBundle>(data.blob as string));
        return 1;
      }
      case 'studies': {
        const local = await store.getStudy(r.id);
        if (!remoteWins(at, local?.updatedAt)) return 0;
        if (r.deleted) {
          if (!local) return 0;
          await store.remoteDeleteStudy(r.id);
        } else {
          await store.remotePutStudy(r.data as StudyRow);
        }
        return 1;
      }
      case 'puzzle_attempts': {
        if (r.deleted || (await store.attemptByUid(r.id))) return 0;
        const { id: _drop, ...attempt } = r.data as PuzzleAttemptRow;
        await store.remoteAddAttempt({ ...attempt, uid: r.id });
        return 1;
      }
      case 'puzzle_review': {
        const local = await store.getPuzzleReview(r.id);
        if (!remoteWins(at, local?.updatedAt)) return 0;
        if (r.deleted) {
          if (!local) return 0;
          await store.remoteDeletePuzzleReview(r.id);
        } else {
          await store.remotePutPuzzleReview({ ...(r.data as PuzzleReviewRow), updatedAt: at });
        }
        return 1;
      }
      case 'study_review': {
        const local = await store.getStudyReview(r.id);
        if (!remoteWins(at, local?.updatedAt)) return 0;
        if (r.deleted) {
          if (!local) return 0;
          await store.remoteDeleteStudyReview(r.id);
        } else {
          await store.remotePutStudyReview({ ...(r.data as StudyReviewRow), updatedAt: at });
        }
        return 1;
      }
      case 'own_puzzle_lines': {
        if (r.deleted || (await store.getOwnLine(r.id))) return 0;
        await store.remotePutOwnLine(r.data as OwnPuzzleLineRow);
        return 1;
      }
      case 'reports': {
        const reports = await loadReports(store);
        const local = reports.find((x) => reportId(x) === r.id);
        if ((r.deleted && !local) || !remoteWins(at, local?.at)) return 0;
        await store.putMeta(REPORTS_KEY, r.deleted ? reports.filter((x) => x !== local) : addReport(reports, r.data as Report));
        return 1;
      }
    }
  }

  /** Attempts arrived from another device: the rating is the replay of the whole history. */
  private async replayRating(): Promise<void> {
    await this.store.putMeta(RATING_KEY, replayRating(await this.store.allAttempts()));
  }
}
