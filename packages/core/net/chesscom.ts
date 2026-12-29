import type { ArchivesResponse, MonthResponse } from './types';
import type { ChesscomStats } from '../journey/ratings';
import type { ChessComGame, TimeClass } from '../types';
import { HttpError, SerialQueue, politeGet } from './http';

// chess.com asks API consumers to make requests serially, not in parallel.
const queue = new SerialQueue(150);

function message(e: unknown): string {
  if (e instanceof HttpError && e.status === 404) return 'No chess.com player with that username.';
  if (e instanceof HttpError && e.status === 429) return 'chess.com is rate limiting requests. Try again in a minute.';
  return (e as Error).message;
}

export function fetchArchives(username: string): Promise<ArchivesResponse> {
  return queue.run(async () => {
    try {
      const res = await politeGet(`https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/games/archives`);
      const body = (await res.json()) as { archives?: string[] };
      return { status: 'ok', urls: body.archives ?? [] };
    } catch (e) {
      return { status: 'error', message: message(e) };
    }
  });
}

export function fetchMonth(url: string, etag?: string): Promise<MonthResponse> {
  return queue.run(async () => {
    try {
      const res = await politeGet(url, { headers: etag ? { 'If-None-Match': etag } : {} });
      if (res.status === 304) return { status: 'not-modified' };
      const body = (await res.json()) as { games?: ChessComGame[] };
      return { status: 'ok', games: body.games ?? [], etag: res.headers.get('etag') ?? undefined };
    } catch (e) {
      return { status: 'error', message: message(e) };
    }
  });
}

interface StatsBody {
  tactics?: { highest?: { rating?: number } };
  [k: `chess_${string}`]: { last?: { rating?: number }; best?: { rating?: number; date?: number }; record?: { win?: number; loss?: number; draw?: number } } | undefined;
}

/** What chess.com itself says of your ratings: their peaks count games that were never fetched. Undefined when it can't be asked. */
export function fetchStats(username: string): Promise<ChesscomStats | undefined> {
  return queue.run(async () => {
    try {
      const res = await politeGet(`https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/stats`);
      return readStats((await res.json()) as StatsBody, Date.now());
    } catch {
      return undefined;
    }
  });
}

export function readStats(body: StatsBody, at: number): ChesscomStats {
  const best: NonNullable<ChesscomStats['best']> = {};
  const current: NonNullable<ChesscomStats['current']> = {};
  const games: NonNullable<ChesscomStats['games']> = {};
  for (const c of ['bullet', 'blitz', 'rapid', 'daily'] as TimeClass[]) {
    const s = body[`chess_${c}`];
    if (s?.best?.rating && s.best.date) best[c] = { rating: s.best.rating, at: s.best.date * 1000 };
    if (s?.last?.rating) current[c] = s.last.rating;
    if (s?.record) games[c] = (s.record.win ?? 0) + (s.record.loss ?? 0) + (s.record.draw ?? 0);
  }
  return { at, best, current, games, ...(body.tactics?.highest?.rating ? { puzzles: body.tactics.highest.rating } : {}) };
}
