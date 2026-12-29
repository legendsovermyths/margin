import { importChessCom as importFrom, importPgnText as importPgn, type ImportDeps } from '@margin/app/library/importer';
import { CHESSCOM_STATS } from '@margin/app/journey/journey';
import { db } from '../../db/schema';
import { saveGames } from '../../db/repo';
import { mergeDuplicates } from '@margin/app/library/duplicates';
import { dexieSyncStore } from '../../sync/store';

export { describeImport, type ImportReport } from '@margin/app/library/importer';

const deps: ImportDeps = {
  archives: (username) => window.margin.chesscom.archives(username),
  month: (req) => window.margin.chesscom.month(req),
  getArchive: (url) => db.archives.get(url),
  putArchive: async (row) => void (await db.archives.put(row)),
  saveGames,
  stats: async (username) => {
    const value = await window.margin.chesscom.stats(username);
    if (value) await db.meta.put({ key: CHESSCOM_STATS, value });
  },
  mergeDuplicates: () => mergeDuplicates(dexieSyncStore(db)),
};

export const importChessCom = (username: string, months: number, onProgress?: (done: number, total: number, label: string) => void) =>
  importFrom(deps, username, months, onProgress);

export const fetchChesscomStats = (username: string) => deps.stats?.(username);

export const importPgnText = (text: string, myUsername?: string) => importPgn(deps, text, myUsername);

export async function availableMonths(username: string): Promise<number> {
  const arch = await window.margin.chesscom.archives(username);
  return arch.status === 'ok' ? arch.urls.length : 0;
}
