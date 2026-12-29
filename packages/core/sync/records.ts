import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import type { EngineEval } from '../types';
import { DEFAULT_RATING, ratePuzzle, type Rating } from '../trainer/glicko2';

/**
 * Cloud sync formats, shared by every client (desktop now, mobile later).
 * docs/SYNC.md describes them; bump a `format` number when a shape changes.
 */

/** Synced tables, in pull order (games before the reviews that belong to them). */
export const SYNC_TABLES = ['settings', 'games', 'game_reviews', 'studies', 'puzzle_attempts', 'puzzle_review', 'own_puzzle_lines', 'study_review', 'reports'] as const;
/**
 * Tables added after the first release. A server that doesn't have one yet
 * must not stop the rest from syncing: its changes wait on the device.
 */
export const LATER_TABLES: ReadonlySet<string> = new Set(['study_review', 'reports']);
export type SyncTable = (typeof SYNC_TABLES)[number];

/** One row as stored in Supabase (user_id and updated_at are filled in by the server). */
export interface CloudRow {
  id: string;
  data: unknown;
  blob?: string | null;
  client_updated_at: number;
  deleted: boolean;
  updated_at?: string;
}

export function tombstone(id: string, at: number): CloudRow {
  return { id, data: null, blob: null, client_updated_at: at, deleted: true };
}

/**
 * Last write wins: should a remote row replace (or delete) the local copy last
 * changed at `localAt`? Equal times keep the local copy, so re-pulling is a no-op.
 */
export function remoteWins(remoteAt: number, localAt: number | undefined): boolean {
  return localAt === undefined || remoteAt > localAt;
}

// ---- Settings ----

/**
 * Settings that follow the user between devices. Everything else stays on the
 * machine: the Lichess token, the engine path, threads and hash.
 */
export const SYNCED_SETTINGS = ['enginePreset', 'theme', 'boardTheme', 'pieceSet', 'sound', 'level', 'tryFirst', 'stopAt', 'notes', 'readAloud', 'summaries', 'chesscomUsername'] as const;
/** Preferences kept in the renderer's local storage, synced as one record each. */
export const SYNCED_PREFERENCES = ['tactics.config', 'analysis.view'] as const;
export type SyncedSettingKey = (typeof SYNCED_SETTINGS)[number] | (typeof SYNCED_PREFERENCES)[number];

export function isSyncedSetting(key: string): key is SyncedSettingKey {
  return (SYNCED_SETTINGS as readonly string[]).includes(key) || (SYNCED_PREFERENCES as readonly string[]).includes(key);
}

/**
 * Where you are in training: today's list with the puzzle you are on, and the
 * puzzle open in Practice; the last milestone you were shown; and what you are
 * working on. Kept in each app's `meta` table with its time of
 * change, and synced as rows of `settings`, so the server needs nothing new.
 */
export const KEPT_RECORDS = ['tactics.today', 'tactics.practice', 'journey.seen', 'coach.focus'] as const;
export type KeptKey = (typeof KEPT_RECORDS)[number];
export const isKept = (key: string): key is KeptKey => (KEPT_RECORDS as readonly string[]).includes(key);

export interface Kept<T = unknown> {
  at: number;
  value: T;
}

// ---- Puzzle rating ----

export interface RatedAttempt {
  uid?: string;
  at: number;
  rated: boolean;
  solved: boolean;
  puzzle: { rating: number; rd: number };
}

/**
 * The puzzle rating from the full attempt history, in time order. Every device
 * replays the same attempts, so every device ends with the same rating.
 */
export function replayRating(attempts: readonly RatedAttempt[], start: Rating = DEFAULT_RATING): Rating {
  const order = attempts.filter((a) => a.rated).sort((a, b) => a.at - b.at || (a.uid ?? '').localeCompare(b.uid ?? ''));
  let r = start;
  for (const a of order) r = ratePuzzle(r, { rating: a.puzzle.rating, rd: a.puzzle.rd }, a.solved);
  return r;
}

// ---- Game reviews ----

/** 2: evaluations that know about repetitions and the 50-move rule, and grades from the tablebase. 3: doubtful moves searched twice. 4: judged by the player's level. */
export const REVIEW_FORMAT = 4;

/** The format of a stored review: one an older app made keeps its own number, so a corrected review replaces it. */
export function reviewFormat(annotations: readonly { passId: string; passVersion: number }[]): number {
  const engine = annotations.find((a) => a.passId === 'engine');
  return Math.min(engine?.passVersion ?? 1, REVIEW_FORMAT);
}

/** Engine lines kept per position, and moves kept per line, when a review is uploaded. */
export const TRIM_LINES = 3;
export const TRIM_PLIES = 10;

/** A game's evaluations, cut down for upload: the top lines, each a few moves long. */
export function trimEvals(evals: readonly EngineEval[]): EngineEval[] {
  return evals.map((e) => (e ? { ...e, lines: e.lines.slice(0, TRIM_LINES).map((l) => ({ ...l, pvUci: l.pvUci.slice(0, TRIM_PLIES) })) } : e));
}

/** Everything a device needs to show a reviewed game without running Stockfish. */
export interface ReviewBundle {
  format: number;
  gameId: string;
  analysedAt: number;
  analysedWith?: string;
  /** Pass outputs with their stamps; the engine pass's evaluations are trimmed. */
  annotations: { passId: string; passVersion: number; stamp: string; data: unknown }[];
  summary?: unknown;
  recap?: unknown;
}

/** Metadata stored next to the bundle, readable without decompressing it. */
export interface ReviewMeta {
  format: number;
  analysedAt: number;
  analysedWith?: string;
  /** When the recap was worded, so a newer one replaces an older one for the same analysis. */
  recapAt?: number;
}

/** Should a remote review replace the local one? A newer format wins, then a newer analysis, then a newer recap. */
export function reviewWins(remote: ReviewMeta, local: { format?: number; analysedAt?: number; recapAt?: number }): boolean {
  if (remote.format > REVIEW_FORMAT) return false;
  if (!local.analysedAt) return true;
  if (local.format !== undefined && remote.format !== local.format) return remote.format > local.format;
  if (remote.analysedAt !== local.analysedAt) return remote.analysedAt > local.analysedAt;
  return (remote.recapAt ?? 0) > (local.recapAt ?? 0);
}

// ---- Compression ----

/** gzip + base64, so a bundle fits a text column and decodes on every platform. */
export async function packJson(value: unknown): Promise<string> {
  const zipped = gzipSync(strToU8(JSON.stringify(value)));
  let bin = '';
  for (let i = 0; i < zipped.length; i += 0x8000) bin += String.fromCharCode(...zipped.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function unpackJson<T>(b64: string): Promise<T> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(strFromU8(gunzipSync(bytes))) as T;
}
