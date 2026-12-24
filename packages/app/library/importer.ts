import type { ChessComGame, Game, Ply, TimeClass } from '@margin/core/types';
import { buildGame, hashString, parsePgnGames, splitPgn } from '@margin/core/chess/pgn';
import type { ArchivesResponse, MonthRequest, MonthResponse } from '@margin/core/net/types';
import type { ArchiveRow } from '../db/rows';

export interface ImportReport {
  added: number;
  skipped: number;
  errors: string[];
}

/** What importing needs from the app: the chess.com API, the archive cache and the game store. */
export interface ImportDeps {
  archives(username: string): Promise<ArchivesResponse>;
  month(req: MonthRequest): Promise<MonthResponse>;
  getArchive(url: string): Promise<ArchiveRow | undefined>;
  putArchive(row: ArchiveRow): Promise<void>;
  /** Save games; known games are kept. Returns how many were new. */
  saveGames(items: { game: Game; plies: Ply[] }[]): Promise<number>;
}

const TIME_CLASSES: Record<string, TimeClass> = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', daily: 'daily', classical: 'classical' };

function fromChessCom(g: ChessComGame, username: string): { game: Game; plies: Ply[] } | string {
  if (g.rules !== 'chess') return 'variant';
  if (!g.pgn) return 'missing PGN';
  const [parsed] = parsePgnGames(g.pgn);
  if (!parsed) return 'unparseable PGN';
  if (parsed.error) return parsed.error;
  const sourceId = g.uuid ?? g.url.split('/').pop() ?? hashString(g.pgn);
  const built = buildGame(parsed, {
    source: 'chesscom',
    sourceId,
    url: g.url,
    pgn: g.pgn,
    playedAt: g.end_time * 1000,
    timeClass: TIME_CLASSES[g.time_class] ?? 'unknown',
    myUsername: username,
  });
  return g.rated === undefined ? built : { ...built, game: { ...built.game, rated: g.rated } };
}

/**
 * Import from chess.com. Archives are fetched one month at a time (the API asks
 * for serial requests); months already fetched are re-validated with their ETag.
 * `months` limits how many of the most recent archives to fetch.
 */
export async function importChessCom(
  deps: ImportDeps,
  username: string,
  months: number,
  onProgress?: (done: number, total: number, label: string) => void,
): Promise<ImportReport> {
  const report: ImportReport = { added: 0, skipped: 0, errors: [] };
  const arch = await deps.archives(username);
  if (arch.status === 'error') throw new Error(arch.message);
  if (!arch.urls.length) throw new Error('This player has no archived games.');
  const urls = arch.urls.slice(-months).reverse();
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i]!;
    const label = url.split('/games/')[1] ?? url;
    onProgress?.(i, urls.length, label);
    const known = await deps.getArchive(url);
    const res = await deps.month({ url, etag: known?.etag });
    if (res.status === 'not-modified') continue;
    if (res.status === 'error') {
      report.errors.push(`${label}: ${res.message}`);
      continue;
    }
    const items: { game: Game; plies: Ply[] }[] = [];
    for (const g of res.games) {
      const r = fromChessCom(g, username);
      if (typeof r === 'string') report.skipped++;
      else items.push(r);
    }
    report.added += await deps.saveGames(items);
    await deps.putArchive({ url, username: username.toLowerCase(), etag: res.etag, fetchedAt: Date.now(), gameCount: res.games.length });
  }
  onProgress?.(urls.length, urls.length, 'Done');
  return report;
}

export async function importPgnText(deps: Pick<ImportDeps, 'saveGames'>, text: string, myUsername?: string): Promise<ImportReport> {
  const report: ImportReport = { added: 0, skipped: 0, errors: [] };
  const items: { game: Game; plies: Ply[] }[] = [];
  for (const chunk of splitPgn(text)) {
    for (const parsed of parsePgnGames(chunk)) {
      if (parsed.error && !parsed.moves.length) {
        report.errors.push(parsed.error);
        continue;
      }
      if (parsed.error) report.errors.push(`${parsed.headers.White ?? '?'}–${parsed.headers.Black ?? '?'}: ${parsed.error} (kept moves before it)`);
      if (!parsed.moves.length) {
        report.skipped++;
        continue;
      }
      items.push(buildGame(parsed, { source: 'pgn', pgn: chunk, myUsername }));
    }
  }
  report.added = await deps.saveGames(items);
  report.skipped += items.length - report.added;
  return report;
}
