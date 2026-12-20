import type { ArchivesResponse, MonthResponse } from '@shared/ipc';
import type { ChessComGame } from '@margin/core/types';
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
